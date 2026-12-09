/**
 * 删除亲写偏好段；可选连带删除由其芯片。
 */

import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { userPreferencesRepository } from '@/infrastructure/indexeddb/user-preferences-repository'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'

export async function deletePreferenceStatement(input: {
  ownerId: string
  preferenceId: string
  /** 默认 false：芯片保留 */
  alsoDeleteChips?: boolean
}): Promise<{ deleted: boolean; chipsRemoved: number }> {
  const startedAt = flowStart('Preferences', 'deletePreferenceStatement', {
    ownerId: input.ownerId,
    preferenceId: input.preferenceId,
    alsoDeleteChips: input.alsoDeleteChips === true
  })
  try {
    const deleted = await userPreferencesRepository.deleteById(input.ownerId, input.preferenceId)
    let chipsRemoved = 0
    if (deleted && input.alsoDeleteChips === true) {
      const ref = `preference:${input.preferenceId}`
      const facts = await portraitFactsRepository.listByOwner(input.ownerId)
      for (const fact of facts) {
        const nextSources = fact.sources.filter(s => s.ref !== ref)
        if (nextSources.length === fact.sources.length) {
          continue
        }
        if (nextSources.length === 0) {
          await portraitFactsRepository.put({
            ...fact,
            sources: [],
            state: 'invalid',
            inPortrait: false,
            credibility: 0.2,
            updatedAt: new Date().toISOString()
          })
        } else {
          await portraitFactsRepository.put({
            ...fact,
            sources: nextSources,
            updatedAt: new Date().toISOString()
          })
        }
        chipsRemoved += 1
      }
    }
    logger.info('Preferences', '删除亲写段完成', {
      ownerId: input.ownerId,
      preferenceId: input.preferenceId,
      deleted,
      chipsRemoved
    })
    flowOk('Preferences', 'deletePreferenceStatement', startedAt, { deleted, chipsRemoved })
    return { deleted, chipsRemoved }
  } catch (error) {
    flowFail('Preferences', 'deletePreferenceStatement', startedAt, error)
    throw error
  }
}
