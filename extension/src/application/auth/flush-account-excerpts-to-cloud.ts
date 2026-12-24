/**
 * 将当前账号桶摘录 flush 到云端（ADR-017 面）。
 * 退登 flush_then_keep / device_invalid：增量 pull 合并后再 push（含 asset），
 * 禁止 replace + allowDestructiveShrink 缩容盖云（保留他端云端条目）。
 * 图片字节：**不**经本函数上云；flush_then_keep 不冲刷媒体上传队列。
 * 用户主动退出「同步后清空」走 Settings → 增量同步（`flushMediaUploadForSignOut` → `waitMediaQueuesForUserSync`）。
 */

import { runIncrementalPreferenceAssetSync } from '@/application/sync/preference-asset-sync'
import { computeNextPushedAtFromContinuousPrefix } from '@/core/memory/compute-next-pushed-at'
import { mergeMemoryItemsByUpdatedAt } from '@/core/memory/merge-memory-items-by-updated-at'
import { MemoryItemSchema, type MemoryItem } from '@/core/memory/memory-item'
import { filterCloudSyncableMemoryItems } from '@/core/memory/memory-item-type'
import { selectMemoryItemsToPush } from '@/core/memory/select-memory-items-to-push'
import { getDeviceSession } from '@/infrastructure/identity/device-session-service'
import { getSyncPrefs, patchSyncPrefs } from '@/infrastructure/identity/sync-prefs-service'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { logger } from '@/infrastructure/logging/logger'
import {
  pullRemoteMemoryItems,
  pushRemoteMemoryItems
} from '@/infrastructure/messaging/memory-sync-api-client'

/** 客户端 Zod 再校验；丢条 → fail-closed（禁止带着残缺集 push）。 */
function parseCloudItemsForFlush(rawItems: MemoryItem[]): MemoryItem[] {
  const items: MemoryItem[] = []
  let dropped = 0
  for (const raw of rawItems) {
    const parsed = MemoryItemSchema.safeParse(raw)
    if (parsed.success) {
      items.push(parsed.data)
    } else {
      dropped += 1
    }
  }
  if (dropped > 0) {
    logger.warn('MemorySync', 'flush pull 校验丢弃', {
      rawCount: rawItems.length,
      kept: items.length,
      dropped
    })
    throw new Error(`pull_parse_dropped:${dropped}`)
  }
  return items
}

/**
 * 失败抛错；调用方决定是否仍退出。
 * @returns 本轮成功 push 的摘录条数（不含 asset）
 */
export async function flushAccountExcerptsToCloud(accountId: string): Promise<number> {
  const device = await getDeviceSession()
  if (!device?.deviceToken) {
    throw new Error('SYNC_NOT_AUTHENTICATED')
  }
  const accessToken = device.deviceToken

  const localItems = await memoryItemRepository.listAllByOwnerId(accountId, {
    includeDeleted: true
  })

  // 全量 pull：与云端并集，禁止本机子集 replace 硬删他端
  const remoteRaw = await pullRemoteMemoryItems(accessToken)
  const remoteParsed = parseCloudItemsForFlush(remoteRaw)
  const remoteItems = filterCloudSyncableMemoryItems(remoteParsed)

  const merged = mergeMemoryItemsByUpdatedAt(localItems, remoteItems, accountId)
  if (merged.length < remoteItems.length || merged.length < localItems.length) {
    throw new Error('merge_shrunk')
  }

  const localById = new Map(localItems.map(item => [item.id, item]))
  const changedLocally = merged.filter(item => {
    const prev = localById.get(item.id)
    return !prev || prev.updatedAt !== item.updatedAt || prev.deletedAt !== item.deletedAt
  })
  if (changedLocally.length > 0) {
    await memoryItemRepository.putMany(changedLocally)
  }

  const syncPrefs = await getSyncPrefs()
  const toPush = selectMemoryItemsToPush(merged, syncPrefs.lastPushedAt)
  let written = 0
  if (toPush.length > 0) {
    const pushResult = await pushRemoteMemoryItems(accessToken, toPush)
    written = pushResult.written
  }

  const assetResult = await runIncrementalPreferenceAssetSync({
    accessToken,
    ownerId: accountId,
    isGenerationValid: async () => true
  })
  if (!assetResult.ok) {
    throw new Error(assetResult.errorCode ?? 'asset_sync_failed')
  }

  const now = new Date().toISOString()
  const nextPushedAt = computeNextPushedAtFromContinuousPrefix({
    toPushOrdered: toPush,
    pushedItems: written === toPush.length ? toPush : toPush.slice(0, written),
    isolatedIds: new Set(),
    previous: syncPrefs.lastPushedAt,
    nowIso: now
  })
  const nextPulledAt =
    remoteItems.length > 0
      ? remoteItems.reduce(
          (max, item) => (item.updatedAt > max ? item.updatedAt : max),
          remoteItems[0]!.updatedAt
        )
      : syncPrefs.lastPulledAt

  await patchSyncPrefs({
    enabled: true,
    ...(nextPushedAt ? { lastPushedAt: nextPushedAt } : {}),
    ...(nextPulledAt ? { lastPulledAt: nextPulledAt } : {})
  })

  return written
}
