/**
 * 偏好正文保存成功后：全量扫描墓碑，主题不在文本则置 clearedFromText。
 */

import { scanPortraitTombstonesForClearedFromText } from '@/core/portrait/portrait-tombstone'
import { portraitTombstonesRepository } from '@/infrastructure/indexeddb/portrait-tombstones-repository'
import { flowOk, flowStart } from '@/infrastructure/logging/flow-log'

/**
 * @returns 更新落库的墓碑条数
 */
export async function syncPortraitTombstonesClearedFromPreferenceText(input: {
  ownerId: string
  preferenceText: string
}): Promise<number> {
  const startedAt = flowStart('Preferences', 'syncPortraitTombstonesCleared', {
    ownerId: input.ownerId
  })
  const rows = await portraitTombstonesRepository.listByOwner(input.ownerId)
  if (rows.length === 0) {
    flowOk('Preferences', 'syncPortraitTombstonesCleared', startedAt, { updated: 0 })
    return 0
  }
  const updates = scanPortraitTombstonesForClearedFromText(rows, input.preferenceText)
  if (updates.length === 0) {
    flowOk('Preferences', 'syncPortraitTombstonesCleared', startedAt, { updated: 0 })
    return 0
  }
  const updated = await portraitTombstonesRepository.putMany(updates)
  flowOk('Preferences', 'syncPortraitTombstonesCleared', startedAt, { updated })
  return updated
}
