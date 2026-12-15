/**
 * sync 本机/远端响应写回规则（Batch 2）。
 * 本机字段始终更新；remoteSkipped 保留旧远端；超 maxStale 不猜。
 */

import { isSyncRemoteStatusWithinMaxStale } from '@/pages/settings/settings-section-load-gate'

export type SyncStatusApplyRemoteInput = {
  remoteSkipped?: boolean
  remoteStatusUnknown?: boolean
  remoteCount: number
  lastRemoteFetchedAtMs: number | null
  nowMs?: number
}

export type SyncStatusApplyRemoteResult = {
  /** 写回的远端计数；null = 保持调用方旧值 */
  nextRemoteCount: number | null
  /** 新的远端拉取墙钟；null = 清空；undefined = 保持旧墙钟 */
  nextFetchedAtMs: number | null | undefined
}

/**
 * 根据 GET_SYNC_STATUS 远端字段决定如何更新页面态。
 */
export function resolveSyncRemoteApply(
  input: SyncStatusApplyRemoteInput
): SyncStatusApplyRemoteResult {
  if (input.remoteSkipped) {
    return { nextRemoteCount: null, nextFetchedAtMs: undefined }
  }
  const nowMs = input.nowMs ?? Date.now()
  if (input.remoteStatusUnknown) {
    if (!isSyncRemoteStatusWithinMaxStale(input.lastRemoteFetchedAtMs, nowMs)) {
      return { nextRemoteCount: 0, nextFetchedAtMs: null }
    }
    return { nextRemoteCount: null, nextFetchedAtMs: undefined }
  }
  return { nextRemoteCount: input.remoteCount, nextFetchedAtMs: nowMs }
}
