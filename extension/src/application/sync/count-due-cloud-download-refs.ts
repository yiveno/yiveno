/**
 * 云字节下拉队列剩余计数（只读）：cloud_fetching + 到期 cloud_pending。
 * waitMediaQueues / 修复条拉回在途共用，避免两套排空口径。
 */

export type CloudDownloadRefCountSlice = {
  status: string
  deletedAt?: string | null | undefined
  blobSha256?: string | null | undefined
  nextRetryAt?: string | null | undefined
}

/**
 * 未排空项数：进行中的 cloud_fetching，以及 nextRetryAt 已到期（或缺省）的 cloud_pending。
 * 无 blobSha256 / 已软删不计。
 */
export function countDueCloudDownloadRefs(
  refs: readonly CloudDownloadRefCountSlice[],
  nowIso: string = new Date().toISOString()
): number {
  let n = 0
  for (const ref of refs) {
    if (ref.deletedAt != null || ref.blobSha256 == null || ref.blobSha256 === undefined) {
      continue
    }
    if (ref.status === 'cloud_fetching') {
      n += 1
      continue
    }
    if (ref.status === 'cloud_pending' && (ref.nextRetryAt == null || ref.nextRetryAt <= nowIso)) {
      n += 1
    }
  }
  return n
}
