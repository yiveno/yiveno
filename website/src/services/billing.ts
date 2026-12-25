/**
 * 官网计费 API（Worker）。
 */

import type { BillingPlanId } from '@yiveno/types'
import { WORKER_ROUTES } from '@yiveno/types'
import { classifyVerifyHttpStatus } from '../billing/checkout-verify-flow'

const API_BASE = (import.meta.env.PUBLIC_API_BASE_URL || 'https://api.yiveno.com')
  .trim()
  .replace(/\/$/, '')

export type { BillingPlanId }

/**
 * 创建 hosted checkout 的结果。
 * - ok：已拿到 Dodo checkout URL
 * - already_subscribed：当前账号已是有效 Pro
 * - failed：其它失败
 */
export type StartCheckoutResult =
  | { status: 'ok'; checkoutUrl: string } // 已拿到 hosted URL
  | { status: 'already_subscribed' } // 当前账号已是有效 Pro
  | { status: 'failed' } // 其它失败

export async function createCheckoutSession(
  accessToken: string,
  plan: BillingPlanId
): Promise<StartCheckoutResult> {
  const res = await fetch(`${API_BASE}${WORKER_ROUTES.BILLING_CHECKOUT_SESSION}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${accessToken}`,
      'content-type': 'application/json'
    },
    body: JSON.stringify({ plan })
  })
  if (res.status === 409) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    if (body?.error === 'already_subscribed') {
      return { status: 'already_subscribed' }
    }
    return { status: 'failed' }
  }
  if (!res.ok) return { status: 'failed' }
  const body = (await res.json()) as { success?: boolean; data?: { checkoutUrl?: string } }
  const checkoutUrl = body.data?.checkoutUrl
  if (!checkoutUrl) return { status: 'failed' }
  return { status: 'ok', checkoutUrl }
}

/**
 * 结账回跳复核：用 Dodo subscriptionId 向 Worker 拉 API 投影。
 * 不信任 URL 本身；成功后调用方再刷新订阅状态。
 * - transient：5xx/429/408 或网络异常 → 调用方退避重试，不报 failed
 * - failed：确定性拒绝（4xx 等）
 */
export type VerifyCheckoutResult =
  | { status: 'ok' } // 投影已写入（或幂等再写）
  | { status: 'failed' } // 确定性拒绝
  | { status: 'transient' } // 可重试瞬态

export async function verifyCheckoutSubscription(
  accessToken: string,
  subscriptionId: string
): Promise<VerifyCheckoutResult> {
  try {
    const res = await fetch(`${API_BASE}${WORKER_ROUTES.BILLING_CHECKOUT_VERIFY}`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({ subscriptionId })
    })
    const kind = classifyVerifyHttpStatus(res.status)
    if (kind === 'transient') return { status: 'transient' }
    if (kind === 'failed') return { status: 'failed' }
    const body = (await res.json().catch(() => null)) as { success?: boolean } | null
    return body?.success ? { status: 'ok' } : { status: 'failed' }
  } catch {
    return { status: 'transient' }
  }
}

/**
 * 创建 Dodo Customer Portal 短时链接（supabase JWT）。
 * - ok：已拿到 portalUrl
 * - not_pro / no_customer：诚实归因
 * - failed：其它失败
 */
export type CreatePortalSessionResult =
  | { status: 'ok'; portalUrl: string } // 已拿到短时 portal URL
  | { status: 'not_pro' } // 非有效 Pro
  | { status: 'no_customer' } // 无 Dodo customer
  | { status: 'failed' } // 其它失败

export async function createPortalSession(accessToken: string): Promise<CreatePortalSessionResult> {
  const res = await fetch(`${API_BASE}${WORKER_ROUTES.BILLING_PORTAL_SESSION}`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${accessToken}`,
      'content-type': 'application/json'
    },
    body: '{}'
  })
  if (res.status === 403) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    if (body?.error === 'not_pro') return { status: 'not_pro' }
    return { status: 'failed' }
  }
  if (res.status === 404) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    if (body?.error === 'no_customer') return { status: 'no_customer' }
    return { status: 'failed' }
  }
  if (!res.ok) return { status: 'failed' }
  const body = (await res.json()) as { success?: boolean; data?: { portalUrl?: string } }
  const portalUrl = body.data?.portalUrl
  if (!portalUrl?.trim()) return { status: 'failed' }
  return { status: 'ok', portalUrl: portalUrl.trim() }
}
