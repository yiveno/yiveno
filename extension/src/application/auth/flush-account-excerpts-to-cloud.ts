/**
 * 将当前账号桶摘录 flush 到云端（ADR-017 面）。
 * 自 background/handlers/account-sync-shared 下沉到 application，供 device_invalid / 退出路径共用，
 * 避免 application → background 边（ESLint / 分层宪法）。
 */

import { filterCloudSyncableMemoryItems } from '@/core/memory/memory-item-type'
import { getDeviceSession } from '@/infrastructure/identity/device-session-service'
import { patchSyncPrefs } from '@/infrastructure/identity/sync-prefs-service'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { replaceRemoteWithLocalItems } from '@/infrastructure/messaging/memory-sync-api-client'

/**
 * 失败抛错；调用方决定是否仍退出。
 */
export async function flushAccountExcerptsToCloud(accountId: string): Promise<number> {
  const items = await memoryItemRepository.listAllByOwnerId(accountId, {
    includeDeleted: true
  })
  const outbound = filterCloudSyncableMemoryItems(items)
  if (outbound.length === 0) {
    return 0
  }
  const device = await getDeviceSession()
  if (!device?.deviceToken) {
    throw new Error('SYNC_NOT_AUTHENTICATED')
  }
  const result = await replaceRemoteWithLocalItems(device.deviceToken, outbound, {
    allowDestructiveShrink: true
  })
  await patchSyncPrefs({
    enabled: true,
    lastPushedAt: new Date().toISOString()
  })
  return result.written
}
