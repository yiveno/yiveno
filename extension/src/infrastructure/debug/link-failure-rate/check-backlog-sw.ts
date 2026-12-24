/**
 * SW：读同步门禁 + pending 最老年龄 → 积压探针。
 * 仅 DEV；失败静默（不挡 flush）。
 */

import { handleSyncBacklogCheck } from '@/infrastructure/debug/link-failure-rate/backlog'
import {
  getAccountBinding,
  getCurrentOwnerId
} from '@/infrastructure/identity/local-profile-service'
import { getSyncPrefs } from '@/infrastructure/identity/sync-prefs-service'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'

/** 周期 / 手动触发积压检查 */
export async function checkSyncBacklogProbeFromSw(): Promise<void> {
  if (!import.meta.env.DEV) {
    return
  }
  try {
    const online =
      typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean'
        ? navigator.onLine
        : true
    const [syncPrefs, binding] = await Promise.all([getSyncPrefs(), getAccountBinding()])
    const signedIn = Boolean(binding?.accountId)
    const syncEnabled = syncPrefs.enabled === true

    if (!syncEnabled || !signedIn || !online) {
      await handleSyncBacklogCheck({
        syncEnabled,
        signedIn,
        online,
        pendingCount: 0,
        oldestPendingUpdatedAt: null
      })
      return
    }

    const ownerId = await getCurrentOwnerId()
    const lastPushedAt =
      typeof syncPrefs.lastPushedAt === 'string' ? syncPrefs.lastPushedAt : undefined
    const agg = await memoryItemRepository.aggregateOwnerSyncCounts(ownerId, {
      ...(lastPushedAt ? { lastPushedAt } : {})
    })

    await handleSyncBacklogCheck({
      syncEnabled,
      signedIn,
      online,
      pendingCount: agg.pendingPush,
      oldestPendingUpdatedAt: agg.oldestPendingUpdatedAt
    })
  } catch {
    // 探针旁路：不挡主路径
  }
}
