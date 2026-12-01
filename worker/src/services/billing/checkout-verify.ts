/**
 * Checkout 回跳复核：用 Dodo API 拉订阅，校验 metadata 与当前用户后投影。
 * 绝不信任回跳 URL 本身；幂等（重复 upsert 同一订阅行）。
 */

import { upsertSubscription } from '../../data-access/supabase'
import type { Env } from '../../types/env'
import { error as logErrorMessage, info, warn } from '../../utils/logger'
import { fetchDodoSubscription } from './dodo-client'
import { isDodoAccessActive, mapDodoStatus, snapshotToSubscriptionRecord } from './normalize'
import { isFakeProviderSubscriptionId, isValidYivenoUserId } from './subscription-id'

export type CheckoutVerifyResult =
  | { ok: true; reason: 'verified' } // 投影已写入（重复调用仍 ok）
  | {
      ok: false
      reason:
        | 'invalid_subscription_id' // 假 / 非法 sub id
        | 'not_found' // Dodo 无此订阅
        | 'not_configured' // 未配 API key
        | 'api_error' // Dodo API 失败
        | 'metadata_mismatch' // metadata.yiveno_user_id ≠ 当前用户
        | 'not_active' // 订阅非 active（含已取消等）
    }

/**
 * 已登录用户携带 subscriptionId：向 Dodo 复核后按 dodo_verify 投影。
 */
export async function verifyCheckoutSubscription(
  env: Env,
  authUserId: string,
  subscriptionIdRaw: string
): Promise<CheckoutVerifyResult> {
  const subscriptionId = subscriptionIdRaw.trim()
  if (isFakeProviderSubscriptionId(subscriptionId)) {
    warn('[Billing] checkout verify：非法订阅 ID', { userId: authUserId })
    return { ok: false, reason: 'invalid_subscription_id' }
  }
  if (!isValidYivenoUserId(authUserId)) {
    warn('[Billing] checkout verify：鉴权 user 非法', { userId: authUserId })
    return { ok: false, reason: 'metadata_mismatch' }
  }

  info('[Billing] checkout verify 开始', { userId: authUserId, subscriptionId })
  const fetched = await fetchDodoSubscription(env, subscriptionId)
  if (!fetched.ok) {
    warn('[Billing] checkout verify：拉取 Dodo 失败', {
      userId: authUserId,
      subscriptionId,
      reason: fetched.reason,
      detail: fetched.detail
    })
    return { ok: false, reason: fetched.reason }
  }

  const metaUserId = fetched.subscription.customUserId?.trim() ?? null
  if (!metaUserId || !isValidYivenoUserId(metaUserId) || metaUserId !== authUserId) {
    warn('[Billing] checkout verify：metadata 与当前用户不一致', {
      userId: authUserId,
      subscriptionId,
      metaUserId
    })
    return { ok: false, reason: 'metadata_mismatch' }
  }

  const localStatus = mapDodoStatus(fetched.subscription.status)
  if (!isDodoAccessActive(localStatus)) {
    warn('[Billing] checkout verify：订阅非 active', {
      userId: authUserId,
      subscriptionId,
      dodoStatus: fetched.subscription.status
    })
    return { ok: false, reason: 'not_active' }
  }

  try {
    const record = snapshotToSubscriptionRecord(fetched.subscription, authUserId, 'dodo_verify')
    await upsertSubscription(env, record)
    info('[Billing] checkout verify：投影已写入', {
      userId: authUserId,
      subscriptionId,
      status: record.status
    })
    return { ok: true, reason: 'verified' }
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    logErrorMessage('[Billing] checkout verify：投影写入失败', {
      userId: authUserId,
      subscriptionId,
      detail
    })
    return { ok: false, reason: 'api_error' }
  }
}
