/**
 * 导入 / 迁入后回退摘录与 asset / 媒体 push 水位，避免旧时间戳条目被挡在 pending 外。
 */

import type { SyncPrefs } from '@/core/identity/sync-prefs'
import { getSyncPrefs, patchSyncPrefs } from '@/infrastructure/identity/sync-prefs-service'
import { logger } from '@/infrastructure/logging/logger'

const PUSH_WATERMARK_KEYS = [
  'lastPushedAt',
  'assetLastPushedAt',
  'mediaRefLastPushedAt'
] as const satisfies ReadonlyArray<keyof SyncPrefs>

function minIsoTimestamp(values: readonly string[]): string | null {
  if (values.length === 0) {
    return null
  }
  let min = values[0]!
  for (const value of values) {
    if (value < min) {
      min = value
    }
  }
  return min
}

/**
 * 同步开启且候选条目最小 updatedAt 早于当前 push 水位时，将相关水位回退到该最小值。
 */
export async function rollbackSyncPushWatermarksAfterImport(
  candidateUpdatedAts: readonly string[]
): Promise<void> {
  const minUpdatedAt = minIsoTimestamp(candidateUpdatedAts)
  if (minUpdatedAt == null) {
    return
  }
  const prefs = await getSyncPrefs()
  if (!prefs.enabled) {
    return
  }

  const patch: Partial<SyncPrefs> = {}
  for (const key of PUSH_WATERMARK_KEYS) {
    const watermark = prefs[key]
    if (typeof watermark === 'string' && minUpdatedAt < watermark) {
      patch[key] = minUpdatedAt
    }
  }
  if (Object.keys(patch).length === 0) {
    return
  }

  await patchSyncPrefs(patch)
  logger.info('Import', '回退 sync push 水位使旧时间戳导入可上云', {
    minUpdatedAt,
    adjusted: Object.keys(patch)
  })
}
