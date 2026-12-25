/**
 * 源站 https 字节抓取队列剩余计数（只读）：与 claimPendingRefs 认领口径对齐。
 * 修复条 / wait 排空与盘点分计：pending|fetching 走自动队列，不算存量手动缺口。
 */

export type SourceFetchRefCountSlice = {
  status: string
  deletedAt?: string | null | undefined
  nextRetryAt?: string | null | undefined
}

/** 进行中的 fetching + 到期（或缺省 nextRetryAt）的 pending。 */
export function countDueSourceFetchRefs(
  refs: readonly SourceFetchRefCountSlice[],
  nowIso: string = new Date().toISOString()
): number {
  let n = 0
  for (const ref of refs) {
    if (ref.deletedAt != null) {
      continue
    }
    if (ref.status === 'fetching') {
      n += 1
      continue
    }
    if (ref.status === 'pending' && (ref.nextRetryAt == null || ref.nextRetryAt <= nowIso)) {
      n += 1
    }
  }
  return n
}

/** 队列内尚未终态的源站抓取（含退避中的 pending），供 UI 剩余张数。 */
export function countSourceFetchQueueRemaining(refs: readonly SourceFetchRefCountSlice[]): number {
  let n = 0
  for (const ref of refs) {
    if (ref.deletedAt != null) {
      continue
    }
    if (ref.status === 'pending' || ref.status === 'fetching') {
      n += 1
    }
  }
  return n
}
