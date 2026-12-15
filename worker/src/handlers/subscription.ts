/**
 * GET /api/subscription — 扩展用 device/Supabase Bearer 查询当前用户是否 Pro。
 * 默认只读投影（零 Dodo）；仅显式 reconcile=1 才实时对账并写投影。
 */

import { getUserSubscription } from '../data-access/supabase'
import { isActiveProUser, isProFromSubscriptionProjection } from '../services/ai/require-pro-user'
import { resolveBillingPlanIdFromProductId, type BillingPlanId } from '../services/billing/plans'
import { reconcileUserSubscription } from '../services/billing/reconcile'
import type { Env } from '../types/env'
import { error as logErrorMessage, info } from '../utils/logger'
import type { Subscription } from '@yiveno/types'

export type SubscriptionStatusPayload = {
  isPro: boolean
  tier: Subscription['tier'] | 'free'
  status: Subscription['status'] | 'inactive'
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
  /** 已知套餐；未知 / 非 Pro → null（不下发 provider_price_id） */
  planId: BillingPlanId | null
}

/**
 * 将订阅行映射为扩展可读快照（未登录/无订阅 → free）。
 * 需 env 以反查 Dodo productId → planId。
 */
export function toSubscriptionStatusPayload(
  env: Env,
  subscription: Subscription | null,
  isPro: boolean
): SubscriptionStatusPayload {
  if (!subscription || !isPro) {
    return {
      isPro: false,
      tier: 'free',
      status: subscription?.status === 'expired' ? 'expired' : 'inactive',
      currentPeriodEnd: subscription?.current_period_end ?? null,
      cancelAtPeriodEnd: false,
      planId: null
    }
  }
  return {
    isPro: true,
    tier: subscription.tier,
    status: subscription.status,
    currentPeriodEnd: subscription.current_period_end,
    cancelAtPeriodEnd: subscription.cancel_at_period_end ?? false,
    planId: resolveBillingPlanIdFromProductId(env, subscription.provider_price_id)
  }
}

/**
 * 查询参数是否显式要求对账。
 * 仅 `reconcile=1` 为真；缺失 / 0 / false / 其它非法值一律不对账。
 */
export function parseSubscriptionReconcileQuery(raw: string | null | undefined): boolean {
  return raw === '1'
}

/**
 * 查询当前用户订阅快照。
 * @param reconcile 默认 false：只读投影；true 时先 Dodo 对账再读投影
 */
export async function handleGetSubscriptionStatus(
  env: Env,
  userId: string,
  options?: { reconcile?: boolean }
): Promise<SubscriptionStatusPayload> {
  const shouldReconcile = options?.reconcile === true

  if (shouldReconcile) {
    const outcome = await reconcileUserSubscription(env, userId)
    info('[Subscription] 已对账', {
      userId,
      isPro: outcome.isPro,
      reason: outcome.reason,
      apiFailed: outcome.apiFailed
    })
    const subscription = await getUserSubscription(env, userId)
    const isPro = await isActiveProUser(env, userId)
    return toSubscriptionStatusPayload(env, subscription, isPro)
  }

  const subscription = await getUserSubscription(env, userId)
  const isPro = isProFromSubscriptionProjection(subscription)
  return toSubscriptionStatusPayload(env, subscription, isPro)
}

/** 包装：失败时打日志并抛出稳定错误码。 */
export async function getSubscriptionStatusOrThrow(
  env: Env,
  userId: string,
  options?: { reconcile?: boolean }
): Promise<SubscriptionStatusPayload> {
  try {
    return await handleGetSubscriptionStatus(env, userId, options)
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    logErrorMessage('[Subscription] 查询失败', { detail: msg, userId })
    throw new Error('subscription_status_failed')
  }
}
