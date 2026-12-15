/**
 * GET /api/account/context — 合并身份有效性、订阅投影、preferredName。
 * 被动读只读投影（零 Dodo、零投影写）；仅 reconcile=1 才对账。
 * 字段级部分失败：订阅/称呼单字段失败 → 该字段 null + error；身份无效由路由层 401。
 */

import { getPreferredNameForUser } from '../data-access/preferred-name'
import { getSubscriptionStatusOrThrow, type SubscriptionStatusPayload } from './subscription'
import type { Env } from '../types/env'
import { error as logErrorMessage, info } from '../utils/logger'

export type AccountContextPayload = {
  identity: {
    valid: true
    userId: string
  }
  subscription: SubscriptionStatusPayload | null
  subscriptionError: string | null
  preferredName: string | null
  preferredNameError: string | null
}

/**
 * 组装账号上下文。调用方已通过 deviceAuth，故 identity 恒 valid。
 */
export async function buildAccountContextPayload(
  env: Env,
  userId: string,
  options?: { reconcile?: boolean }
): Promise<AccountContextPayload> {
  const shouldReconcile = options?.reconcile === true

  let subscription: SubscriptionStatusPayload | null = null
  let subscriptionError: string | null = null
  try {
    subscription = await getSubscriptionStatusOrThrow(env, userId, {
      reconcile: shouldReconcile
    })
  } catch (err) {
    subscriptionError =
      err instanceof Error && err.message === 'subscription_status_failed'
        ? 'subscription_status_failed'
        : 'subscription_status_failed'
    logErrorMessage('[AccountContext] 订阅字段失败', {
      userId,
      detail: err instanceof Error ? err.message : String(err)
    })
  }

  let preferredName: string | null = null
  let preferredNameError: string | null = null
  try {
    const result = await getPreferredNameForUser(env, userId)
    if (!result.ok) {
      preferredNameError = result.error
      logErrorMessage('[AccountContext] 称呼字段失败', { userId, error: result.error })
    } else {
      preferredName = result.preferredName
    }
  } catch (err) {
    preferredNameError = 'profile_read_failed'
    logErrorMessage('[AccountContext] 称呼字段异常', {
      userId,
      detail: err instanceof Error ? err.message : String(err)
    })
  }

  info('[AccountContext] 已组装', {
    userId,
    hasSubscription: subscription !== null,
    subscriptionError,
    hasPreferredName: preferredName !== null,
    preferredNameError,
    reconcile: shouldReconcile
  })

  return {
    identity: { valid: true, userId },
    subscription,
    subscriptionError,
    preferredName,
    preferredNameError
  }
}
