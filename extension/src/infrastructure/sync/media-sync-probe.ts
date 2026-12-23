/**
 * 扩展侧媒体上传探针（聚合计数；不含内容 / PII）。
 */

import { logger } from '@/infrastructure/logging/logger'

export type ExtensionMediaSyncProbeEvent =
  | 'upload_success'
  | 'upload_failed'
  | 'upload_dead_letter'
  | 'quota_blocked'
  | 'privacy_blocked'
  | 'pull_success'
  | 'pull_failed'
  | 'download_success'
  | 'download_failed'
  | 'download_verify_failed'
  | 'download_quota_fused'
  | 'sign_out_flush_started'
  | 'sign_out_flush_done'
  | 'sign_out_flush_skipped'

const counts: Record<ExtensionMediaSyncProbeEvent, number> = {
  upload_success: 0,
  upload_failed: 0,
  upload_dead_letter: 0,
  quota_blocked: 0,
  privacy_blocked: 0,
  pull_success: 0,
  pull_failed: 0,
  download_success: 0,
  download_failed: 0,
  download_verify_failed: 0,
  download_quota_fused: 0,
  sign_out_flush_started: 0,
  sign_out_flush_done: 0,
  sign_out_flush_skipped: 0
}

/** 单次事件 +1（仅内存聚合；日志不含 sha / URL）。 */
export function recordExtensionMediaSyncProbe(
  event: ExtensionMediaSyncProbeEvent,
  detail?: Record<string, unknown>
): void {
  counts[event] += 1
  logger.info('MemorySync', event, {
    event,
    aggregateCount: counts[event],
    ...(detail ?? {})
  })
}

/** 测试 / 诊断：读取当前聚合计数快照。 */
export function snapshotExtensionMediaSyncProbeCounts(): Readonly<
  Record<ExtensionMediaSyncProbeEvent, number>
> {
  return { ...counts }
}

/** 测试：清零计数。 */
export function resetExtensionMediaSyncProbeForTests(): void {
  for (const key of Object.keys(counts) as ExtensionMediaSyncProbeEvent[]) {
    counts[key] = 0
  }
}
