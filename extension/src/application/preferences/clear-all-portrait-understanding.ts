/**
 * 清除全部了解：只清 portrait_facts 本桶；不动亲写偏好、金库与抑制规则。
 * 抑制是用户纠正资产，清了解不得顺带抹掉。
 */

import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'

export async function clearAllPortraitUnderstanding(ownerId: string): Promise<{
  clearedFacts: number
}> {
  const startedAt = flowStart('Preferences', 'clearAllPortraitUnderstanding', { ownerId })
  try {
    const clearedFacts = await portraitFactsRepository.clearByOwner(ownerId)
    flowOk('Preferences', 'clearAllPortraitUnderstanding', startedAt, {
      clearedFacts
    })
    return { clearedFacts }
  } catch (error) {
    flowFail('Preferences', 'clearAllPortraitUnderstanding', startedAt, error)
    throw error
  }
}
