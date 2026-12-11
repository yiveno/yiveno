/**
 * 删除单条了解：soft（撤销窗）/ commit_tombstone / undo / immediate。
 */

import {
  hashPreferenceTextVersion,
  preferenceTextContainsTheme,
  type PortraitTombstoneRecord
} from '@/core/portrait/portrait-tombstone'
import { normalizePortraitValue } from '@/core/portrait/portrait-facts'
import type { PortraitFactRecord } from '@/core/portrait/portrait-facts'
import type { DeletePortraitUnderstandingMode } from '@/core/preferences/delete-portrait-understanding-mode'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { portraitTombstonesRepository } from '@/infrastructure/indexeddb/portrait-tombstones-repository'
import { ensurePortraitSuppressionsMigratedToTombstones } from '@/infrastructure/storage/migrate-portrait-suppressions-to-tombstones'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'

export type { DeletePortraitUnderstandingMode }

export type DeletePortraitUnderstandingResult =
  | {
      ok: true
      mode: DeletePortraitUnderstandingMode
      /** soft 时回传快照，供 UI 撤销 */
      restoreFact?: PortraitFactRecord
    }
  | {
      ok: false
      errorCode: 'FACT_NOT_FOUND' | 'TOMBSTONE_NOT_PENDING'
    }

async function resolvePreferenceTextForOwner(ownerId: string): Promise<string> {
  const prefs = await userPreferencesRepository.listByOwner(ownerId)
  // canonical：按 createdAt 升序空行拼接（与产品文档一致）
  const sorted = [...prefs].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  return sorted
    .map(p => p.text.trim())
    .filter(Boolean)
    .join('\n\n')
}

function buildTombstoneForFact(input: {
  fact: PortraitFactRecord
  preferenceText: string
  nowIso: string
}): PortraitTombstoneRecord {
  const value = normalizePortraitValue(input.fact.value)
  return {
    id: input.fact.id,
    ownerId: input.fact.ownerId,
    slot: input.fact.slot,
    value,
    preferenceTextVersion: hashPreferenceTextVersion(input.preferenceText),
    themeInTextAtDelete: preferenceTextContainsTheme(input.preferenceText, value),
    clearedFromText: false,
    deletedAt: input.nowIso
  }
}

async function invalidateFact(
  fact: PortraitFactRecord,
  nowIso: string
): Promise<PortraitFactRecord> {
  const next: PortraitFactRecord = {
    ...fact,
    state: 'invalid',
    inPortrait: false,
    credibility: 0.2,
    updatedAt: nowIso
  }
  await portraitFactsRepository.put(next)
  return next
}

/**
 * 执行删除相位。
 */
export async function deletePortraitUnderstanding(input: {
  ownerId: string
  factId: string
  mode: DeletePortraitUnderstandingMode
  /** undo 时必填：soft 返回的快照 */
  restoreFact?: PortraitFactRecord
}): Promise<DeletePortraitUnderstandingResult> {
  const startedAt = flowStart('Preferences', 'deletePortraitUnderstanding', {
    ownerId: input.ownerId,
    factId: input.factId,
    mode: input.mode
  })
  try {
    await ensurePortraitSuppressionsMigratedToTombstones(input.ownerId)
    const nowIso = new Date().toISOString()

    if (input.mode === 'undo') {
      const snapshot = input.restoreFact
      if (!snapshot || snapshot.id !== input.factId || snapshot.ownerId !== input.ownerId) {
        flowOk('Preferences', 'deletePortraitUnderstanding', startedAt, {
          ok: false,
          reason: 'undo_snapshot_missing'
        })
        return { ok: false, errorCode: 'FACT_NOT_FOUND' }
      }
      await portraitFactsRepository.put(snapshot)
      await portraitTombstonesRepository.deleteById(input.factId)
      flowOk('Preferences', 'deletePortraitUnderstanding', startedAt, { mode: 'undo' })
      return { ok: true, mode: 'undo' }
    }

    const fact = await portraitFactsRepository.getById(input.factId)
    if (!fact || fact.ownerId !== input.ownerId) {
      flowOk('Preferences', 'deletePortraitUnderstanding', startedAt, { ok: false })
      return { ok: false, errorCode: 'FACT_NOT_FOUND' }
    }

    if (input.mode === 'soft') {
      const restoreFact = { ...fact }
      await invalidateFact(fact, nowIso)
      flowOk('Preferences', 'deletePortraitUnderstanding', startedAt, { mode: 'soft' })
      return { ok: true, mode: 'soft', restoreFact }
    }

    if (input.mode === 'commit_tombstone') {
      if (fact.state !== 'invalid') {
        // 防御：未 soft 也可提交——先 invalid 再记墓碑
        await invalidateFact(fact, nowIso)
      }
      const preferenceText = await resolvePreferenceTextForOwner(input.ownerId)
      const tombstone = buildTombstoneForFact({
        fact,
        preferenceText,
        nowIso
      })
      await portraitTombstonesRepository.put(tombstone)
      flowOk('Preferences', 'deletePortraitUnderstanding', startedAt, {
        mode: 'commit_tombstone'
      })
      return { ok: true, mode: 'commit_tombstone' }
    }

    // immediate
    await invalidateFact(fact, nowIso)
    const preferenceText = await resolvePreferenceTextForOwner(input.ownerId)
    const tombstone = buildTombstoneForFact({
      fact,
      preferenceText,
      nowIso
    })
    await portraitTombstonesRepository.put(tombstone)
    flowOk('Preferences', 'deletePortraitUnderstanding', startedAt, { mode: 'immediate' })
    return { ok: true, mode: 'immediate' }
  } catch (error) {
    flowFail('Preferences', 'deletePortraitUnderstanding', startedAt, error)
    throw error
  }
}
