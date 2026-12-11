/**
 * 偏好正文保存成功后：亲写否定主题 → 已有同主题画像条目标 contested。
 * 无已有条目时不建芯片；否定证据仍由亲写正文 + extractPortraitDenialEvidence 承载。
 */

import { collectContestedUpdatesFromPreferenceDenials } from '@/core/portrait/portrait-user-write-contradiction'
import { portraitFactsRepository } from '@/infrastructure/indexeddb/portrait-facts-repository'
import { flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'

/**
 * @returns 更新为 contested 的条数
 */
export async function syncPortraitContestedFromPreferenceDenials(input: {
  ownerId: string
  preferenceText: string
  nowIso?: string
}): Promise<number> {
  const startedAt = flowStart('Preferences', 'syncPortraitDenialContested', {
    ownerId: input.ownerId
  })
  const nowIso = input.nowIso ?? new Date().toISOString()
  const existing = await portraitFactsRepository.listByOwner(input.ownerId)
  const updates = collectContestedUpdatesFromPreferenceDenials({
    existing,
    ownerId: input.ownerId,
    preferenceText: input.preferenceText,
    nowIso
  })
  if (updates.length === 0) {
    flowOk('Preferences', 'syncPortraitDenialContested', startedAt, { updated: 0 })
    return 0
  }
  const updated = await portraitFactsRepository.putMany(updates)
  logger.info('Preferences', '亲写否定→已有条目标有争议', {
    ownerId: input.ownerId,
    updated,
    themes: updates.map(u => u.value)
  })
  flowOk('Preferences', 'syncPortraitDenialContested', startedAt, { updated })
  return updated
}
