/**
 * 媒体同步运维探针（聚合计数 · 不报内容）。
 * 签发 / confirm / 配额拒绝；经结构化 info 便于 tail 聚合。
 */

import { info } from '../../utils/logger'

export type MediaSyncProbeEvent =
  'presign_put' | 'presign_get' | 'presign_confirm' | 'quota_denied' | 'presign_error'

const SCOPE = 'MediaSyncProbe'

/** 单次事件计数 +1（无 PII / 无 sha256 / 无 URL）。 */
export function recordMediaSyncProbe(
  event: MediaSyncProbeEvent,
  detail?: Record<string, unknown>
): void {
  info(`[${SCOPE}] ${event}`, {
    event,
    ...(detail ?? {})
  })
}
