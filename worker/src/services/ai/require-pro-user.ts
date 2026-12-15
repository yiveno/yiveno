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
 * 判断用户是否为有效 Pro 订阅（同步 / hosted LLM / embed 门禁）。
 */
export async function isActiveProUser(env: Env, userId: string): Promise<boolean> {
  const subscription = await getUserSubscription(env, userId)
  if (!subscription || !isProFromSubscriptionProjection(subscription)) {
    return false
  }

  const accessToken = (env.DODO_PAYMENTS_API_KEY || '').trim()
  if (!accessToken) {
    warn('[ProGate] 未配置 DODO_PAYMENTS_API_KEY，仅用投影门禁（生产须配置）')
    return true
  }

  const freshness = decideEntitlementFreshness({
    verificationStatus: subscription.verification_status,
    lastVerifiedAt: subscription.last_verified_at
  })

  if (freshness === 'fresh') {
    return true
  }
  if (freshness === 'deny') {
    return false
  }

  const outcome = await reconcileUserSubscription(env, userId)
  if (outcome.isPro) {
    return true
  }

  if (outcome.apiFailed) {
    const grace = decideEntitlementFreshness({
      verificationStatus: subscription.verification_status,
      lastVerifiedAt: subscription.last_verified_at,
      apiFailed: true
    })
    return grace === 'grace_ok'
  }

  return false
}
