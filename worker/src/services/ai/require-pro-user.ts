/**
 * Pro 用户校验（§A.3.2：投影 + 新鲜度 + 对账）
 */

import type { Subscription } from '@yiveno/types'

import { getUserSubscription } from '../../data-access/supabase'
import type { Env } from '../../types/env'
import { warn } from '../../utils/logger'
import { decideEntitlementFreshness } from '../billing/entitlement-policy'
import { reconcileUserSubscription } from '../billing/reconcile'
import { isFakeProviderSubscriptionId } from '../billing/subscription-id'

/** 有效 Pro 访问解析：含订阅周期，供额度周期与续订日对齐。 */
export type ActiveProAccess = {
  isPro: boolean
  currentPeriodStart: string | null
  currentPeriodEnd: string | null
}

function periodFromSubscription(subscription: Subscription | null): {
  currentPeriodStart: string | null
  currentPeriodEnd: string | null
} {
  if (!subscription) {
    return { currentPeriodStart: null, currentPeriodEnd: null }
  }
  const start = subscription.current_period_start?.trim() || null
  const end = subscription.current_period_end?.trim() || null
  return { currentPeriodStart: start, currentPeriodEnd: end }
}

/**
 * 仅读投影判定是否 Pro（不调 Dodo、不写投影）。
 * 供 GET subscription 被动展示；敏感门禁仍走 isActiveProUser。
 */
export function isProFromSubscriptionProjection(
  subscription: Subscription | null,
  nowMs = Date.now()
): boolean {
  if (!subscription || subscription.tier !== 'pro' || subscription.status !== 'active') {
    return false
  }
  if (subscription.verification_status === 'mismatch') {
    return false
  }
  if (isFakeProviderSubscriptionId(subscription.provider_subscription_id)) {
    return false
  }
  const endRaw = subscription.current_period_end
  if (endRaw == null || (typeof endRaw === 'string' && !endRaw.trim())) {
    return false
  }
  const endMs = Date.parse(String(endRaw))
  if (!Number.isFinite(endMs) || endMs <= nowMs) {
    return false
  }
  return true
}

/**
 * 解析是否有效 Pro，并带出当前订阅周期（额度周期锚点）。
 */
export async function resolveActiveProAccess(env: Env, userId: string): Promise<ActiveProAccess> {
  const subscription = await getUserSubscription(env, userId)
  if (!subscription || !isProFromSubscriptionProjection(subscription)) {
    return { isPro: false, currentPeriodStart: null, currentPeriodEnd: null }
  }

  const accessToken = (env.DODO_PAYMENTS_API_KEY || '').trim()
  if (!accessToken) {
    warn('[ProGate] 未配置 DODO_PAYMENTS_API_KEY，仅用投影门禁（生产须配置）')
    return { isPro: true, ...periodFromSubscription(subscription) }
  }

  const freshness = decideEntitlementFreshness({
    verificationStatus: subscription.verification_status,
    lastVerifiedAt: subscription.last_verified_at
  })

  if (freshness === 'fresh') {
    return { isPro: true, ...periodFromSubscription(subscription) }
  }
  if (freshness === 'deny') {
    return { isPro: false, currentPeriodStart: null, currentPeriodEnd: null }
  }

  const outcome = await reconcileUserSubscription(env, userId)
  if (outcome.isPro) {
    return { isPro: true, ...periodFromSubscription(outcome.subscription ?? subscription) }
  }

  if (outcome.apiFailed) {
    const grace = decideEntitlementFreshness({
      verificationStatus: subscription.verification_status,
      lastVerifiedAt: subscription.last_verified_at,
      apiFailed: true
    })
    if (grace === 'grace_ok') {
      return { isPro: true, ...periodFromSubscription(subscription) }
    }
  }

  return { isPro: false, currentPeriodStart: null, currentPeriodEnd: null }
}

/**
 * 判断用户是否为有效 Pro 订阅（同步 / hosted LLM / embed 门禁）。
 */
export async function isActiveProUser(env: Env, userId: string): Promise<boolean> {
  return (await resolveActiveProAccess(env, userId)).isPro
}
