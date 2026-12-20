/**
 * 条目云同步视觉态（Detail / Vault 摘录卡共用）。
 * 口径：已登录且开同步的摘录相对 lastPushedAt；书签不上云 → null。
 * 同步中 = 条目待推且 SyncRuntime 新鲜 running（不新造状态机）。
 */

import type { SyncRuntime } from '@/core/identity/sync-runtime'
import { isSyncRuntimeRunningFresh } from '@/core/identity/sync-status-view'
import type { SupportedMemoryItemType } from '@/core/memory/memory-item-type'

/** 云朵 icon 三态。 */
export type MemoryCloudSyncVisualState = 'synced' | 'unsynced' | 'syncing'

/**
 * 本条摘录是否待上云：须已登录且开同步；相对 lastPushedAt 严格大于。
 * 未登录 / 未开同步 → false（调用方据此不渲染 icon）。
 */
export function isMemoryExcerptPendingCloudPush(input: {
  itemType: SupportedMemoryItemType | string
  signedIn: boolean
  syncEnabled: boolean
  lastPushedAt: string | undefined
  updatedAt: string
}): boolean {
  if (input.itemType !== 'text_excerpt') {
    return false
  }
  if (!input.signedIn || !input.syncEnabled) {
    return false
  }
  const watermark = input.lastPushedAt?.trim()
  if (!watermark) {
    return true
  }
  return input.updatedAt > watermark
}

/**
 * 解析条目云同步视觉态；不适用（书签 / 未登录 / 未开同步）→ null。
 */
export function resolveMemoryCloudSyncVisualState(input: {
  itemType: SupportedMemoryItemType | string
  signedIn: boolean
  syncEnabled: boolean
  lastPushedAt: string | undefined
  updatedAt: string
  syncRuntime: SyncRuntime | null | undefined
  nowMs?: number
}): MemoryCloudSyncVisualState | null {
  if (input.itemType !== 'text_excerpt') {
    return null
  }
  if (!input.signedIn || !input.syncEnabled) {
    return null
  }
  const pending = isMemoryExcerptPendingCloudPush(input)
  const nowMs = input.nowMs ?? Date.now()
  if (pending && isSyncRuntimeRunningFresh(input.syncRuntime, nowMs)) {
    return 'syncing'
  }
  return pending ? 'unsynced' : 'synced'
}
