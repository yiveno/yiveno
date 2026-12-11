/**
 * 清除全部了解：逐条记 tombstone 后清 portrait_facts；不动亲写偏好与金库。
 */

import {
  hashPreferenceTextVersion,
  preferenceTextContainsTheme,
  type PortraitTombstoneRecord
} from '@/core/portrait/portrait-tombstone'
import { normalizePortraitValue } from '@/core/portrait/portrait-facts'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { portraitTombstonesRepository } from '@/infrastructure/indexeddb/portrait-tombstones-repository'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'
import { ensurePortraitSuppressionsMigratedToTombstones } from '@/infrastructure/storage/migrate-portrait-suppressions-to-tombstones'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'

export async function clearAllPortraitUnderstanding(ownerId: string): Promise<{
  clearedFacts: number
  tombstonesWritten: number
}> {
  const startedAt = flowStart('Preferences', 'clearAllPortraitUnderstanding', { ownerId })
  try {
    await ensurePortraitSuppressionsMigratedToTombstones(ownerId)
    const [facts, prefs] = await Promise.all([
      portraitFactsRepository.listByOwner(ownerId),
      userPreferencesRepository.listByOwner(ownerId)
    ])
    const sorted = [...prefs].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    const preferenceText = sorted
      .map(p => p.text.trim())
      .filter(Boolean)
      .join('\n\n')
    const textVersion = hashPreferenceTextVersion(preferenceText)
    const nowIso = new Date().toISOString()
    const tombstones: PortraitTombstoneRecord[] = []
    for (const fact of facts) {
      if (fact.state === 'invalid') {
        // 已失效仍记墓碑，防编译/提炼再生
      }
      const value = normalizePortraitValue(fact.value)
      tombstones.push({
        id: fact.id,
        ownerId: fact.ownerId,
        slot: fact.slot,
        value,
        preferenceTextVersion: textVersion,
        themeInTextAtDelete: preferenceTextContainsTheme(preferenceText, value),
        clearedFromText: false,
        deletedAt: nowIso
      })
    }
    const tombstonesWritten = await portraitTombstonesRepository.putMany(tombstones)
    const clearedFacts = await portraitFactsRepository.clearByOwner(ownerId)
    flowOk('Preferences', 'clearAllPortraitUnderstanding', startedAt, {
      clearedFacts,
      tombstonesWritten
    })
    return { clearedFacts, tombstonesWritten }
  } catch (error) {
    flowFail('Preferences', 'clearAllPortraitUnderstanding', startedAt, error)
    throw error
  }
}
