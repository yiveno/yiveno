/**
 * 清除全部了解：只清 portrait_facts 本桶 + 抑制规则；不动亲写偏好与金库。
 */

import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { clearPortraitSuppressionsForOwner } from '@/infrastructure/storage/portrait-suppression-storage'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'

export async function clearAllPortraitUnderstanding(ownerId: string): Promise<{
  clearedFacts: number
  clearedSuppressions: number
}> {
  const startedAt = flowStart('Preferences', 'clearAllPortraitUnderstanding', { ownerId })
  try {
    const clearedFacts = await portraitFactsRepository.clearByOwner(ownerId)
    const clearedSuppressions = await clearPortraitSuppressionsForOwner(ownerId)
    flowOk('Preferences', 'clearAllPortraitUnderstanding', startedAt, {
      clearedFacts,
      clearedSuppressions
    })
    return { clearedFacts, clearedSuppressions }
  } catch (error) {
    flowFail('Preferences', 'clearAllPortraitUnderstanding', startedAt, error)
    throw error
  }
}
