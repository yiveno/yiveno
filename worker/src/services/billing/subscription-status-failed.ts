/**
 * 订阅查询基础设施失败（503 subscription_status_failed）的可归因 reasonCode。
 * 禁止折 Free；调用方原样写入 JSON，供扩展日志 / 分类。
 */

import { isSupabaseDataAccessError, type SupabaseDataAccessError } from '../../data-access/supabase'
import { isTimeoutAbortError } from '../../utils/race-with-timeout'

/** 闭集主码；PostgREST 等细节码亦允许透传（字符串）。 */
export type SubscriptionStatusFailedReasonCode =
  'timeout' | 'supabase_unavailable' | 'not_configured' | 'client_unavailable' | 'unknown'

export type SubscriptionStatusFailedBody = {
  error: 'subscription_status_failed'
  reasonCode: string
}

/** 从 SupabaseDataAccessError.message 抽出 detail（`supabase_unavailable:X` → X）。 */
function detailFromSupabaseError(err: SupabaseDataAccessError): string {
  const prefix = 'supabase_unavailable:'
  if (err.message.startsWith(prefix)) {
    const detail = err.message.slice(prefix.length).trim()
    return detail || 'supabase_unavailable'
  }
  return 'supabase_unavailable'
}

/**
 * 将捕获的订阅查询失败归一为 reasonCode。
 * 超时 / Supabase 基础设施 / 未知。
 */
export function resolveSubscriptionStatusFailedReasonCode(err: unknown): string {
  if (isTimeoutAbortError(err)) {
    return 'timeout'
  }
  if (isSupabaseDataAccessError(err)) {
    return detailFromSupabaseError(err)
  }
  return 'unknown'
}

/** 503 响应体：error + reasonCode（可归因；禁止只回裸 error）。 */
export function subscriptionStatusFailedBody(err: unknown): SubscriptionStatusFailedBody {
  return {
    error: 'subscription_status_failed',
    reasonCode: resolveSubscriptionStatusFailedReasonCode(err)
  }
}
