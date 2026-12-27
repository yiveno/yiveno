/**
 * Memory 云同步 Pro 门禁（可单测，避免 mock.module 污染其它路由测试）。
 */

import { isSupabaseDataAccessError } from '../../data-access/supabase'
import type { Env } from '../../types/env'
import { isActiveProUser } from '../ai/require-pro-user'
import { resolveSubscriptionStatusFailedReasonCode } from '../billing/subscription-status-failed'

export type DenyUnlessActiveProResult =
  | { error: 'pro_required'; status: 403 } // 确定性非 Pro
  | {
      error: 'subscription_status_failed'
      status: 503
      reasonCode: string
    } // 订阅查询基础设施失败（勿折 Free）
  | null

/**
 * 写/拉同步前校验有效 Pro。
 * @returns null 表示通过；否则为应返回的 JSON 错误体 + HTTP 状态。
 */
export async function denyUnlessActivePro(
  env: Env,
  userId: string
): Promise<DenyUnlessActiveProResult> {
  try {
    const isPro = await isActiveProUser(env, userId)
    if (!isPro) {
      return { error: 'pro_required', status: 403 }
    }
    return null
  } catch (err) {
    if (isSupabaseDataAccessError(err)) {
      return {
        error: 'subscription_status_failed',
        status: 503,
        reasonCode: resolveSubscriptionStatusFailedReasonCode(err)
      }
    }
    throw err
  }
}
