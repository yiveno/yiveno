/**
 * 计费路由：checkout、回跳复核、Customer Portal。
 * Checkout / Portal 不授 Pro；回跳复核经 Dodo API 校验后按 dodo_verify 投影。
 */

import { Hono } from 'hono'
import { createDodoCheckout, createDodoPortalSession } from '../services/billing/dodo-client'
import { verifyCheckoutSubscription } from '../services/billing/checkout-verify'
import { parseBillingPlanId, resolveDodoProductId } from '../services/billing/plans'
import { getLatestUserSubscriptionRow } from '../data-access/supabase'
import { getSubscriptionStatusOrThrow } from '../handlers/subscription'
import { deviceOrSupabaseAuth } from '../middleware/device-or-supabase-auth'
import { rejectIfAnonymous } from '../middleware/reject-if-anonymous'
import { supabaseAuth } from '../middleware/supabase-auth'
import type { Env } from '../types/env'
import { error as logErrorMessage, info } from '../utils/logger'

type BillingVars = {
  Bindings: Env
  Variables: {
    supabaseUserId: string
    supabaseAccessToken: string
    supabaseUserEmail: string | null
  }
}

export const billingRouter = new Hono<BillingVars>()

function websiteBase(env: Env): string {
  return (env.WEBSITE_URL || '').replace(/\/$/, '') || 'https://yiveno.com'
}

billingRouter.use('/checkout-session', supabaseAuth())
billingRouter.use('/checkout/verify', supabaseAuth())

/** POST /api/billing/checkout-session */
billingRouter.post('/checkout-session', async c => {
  const userId = c.get('supabaseUserId')
  const email = c.get('supabaseUserEmail')
  let body: unknown
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: 'invalid_json' }, 400)
  }
  const planRaw =
    body && typeof body === 'object' && 'plan' in body ? (body as { plan: unknown }).plan : null
  const plan = parseBillingPlanId(planRaw, c.env)
  if (!plan) {
    return c.json({ error: 'invalid_plan' }, 400)
  }

  const productId = resolveDodoProductId(c.env, plan)
  if (!productId) {
    logErrorMessage('[Billing] 套餐未配置 Dodo Product ID', { plan })
    return c.json({ error: 'plan_not_configured' }, 503)
  }

  info('[Billing] checkout-session 开始', { userId, plan })
  // 匿名 / 无邮箱：Dodo 结账需 email → 干净 400（非 500）
  if (!email?.trim()) {
    return c.json({ error: 'email_required' }, 400)
  }

  // 有效 Pro（含周期结束取消仍在期内）不得再开新单，改走 Customer Portal。
  // 订阅查询基础设施失败 → 503（禁止折成 Free 后继续开单）
  let entitlement: Awaited<ReturnType<typeof getSubscriptionStatusOrThrow>>
  try {
    entitlement = await getSubscriptionStatusOrThrow(c.env, userId, { reconcile: true })
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    logErrorMessage('[Billing] checkout-session 订阅查询失败', { userId, detail })
    return c.json({ error: 'subscription_status_failed' }, 503)
  }
  if (entitlement.isPro) {
    info('[Billing] 已是有效 Pro，拒绝新 checkout', {
      userId,
      status: entitlement.status,
      cancelAtPeriodEnd: entitlement.cancelAtPeriodEnd
    })
    return c.json({ error: 'already_subscribed' }, 409)
  }

  info('[Billing] 创建 checkout-session', { userId, plan })
  const result = await createDodoCheckout(c.env, {
    userId,
    productId,
    email,
    // 回跳定价页（中性标记）：成败由 Dodo 追加的 status + 投影对账判定；产品致谢归欢迎信
    returnUrl: `${websiteBase(c.env)}/pricing?checkout=return`
  })
  if (!result.ok) {
    return c.json(
      { error: result.reason === 'not_configured' ? 'dodo_not_configured' : 'checkout_failed' },
      result.reason === 'not_configured' ? 503 : 502
    )
  }
  return c.json({ success: true, data: { checkoutUrl: result.checkoutUrl } })
})

/**
 * POST /api/billing/checkout/verify
 * 结账回跳复核：body.subscriptionId → Dodo API；metadata 与当前用户一致且 active 才投影。
 * 不信任回跳参数本身；幂等。
 */
billingRouter.post('/checkout/verify', async c => {
  const userId = c.get('supabaseUserId')
  let body: unknown
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: 'invalid_json' }, 400)
  }
  const subscriptionId =
    body && typeof body === 'object' && 'subscriptionId' in body
      ? (body as { subscriptionId: unknown }).subscriptionId
      : null
  if (typeof subscriptionId !== 'string' || !subscriptionId.trim()) {
    return c.json({ error: 'invalid_subscription_id' }, 400)
  }

  info('[Billing] checkout/verify 请求', { userId, subscriptionId: subscriptionId.trim() })
  const result = await verifyCheckoutSubscription(c.env, userId, subscriptionId)
  if (!result.ok) {
    const status =
      result.reason === 'not_configured'
        ? 503
        : result.reason === 'not_found' || result.reason === 'invalid_subscription_id'
          ? 404
          : result.reason === 'metadata_mismatch' || result.reason === 'not_active'
            ? 403
            : 502
    return c.json({ error: result.reason }, status)
  }
  return c.json({ success: true, data: { reason: result.reason } })
})

/**
 * POST /api/billing/portal-session
 * 双栈：扩展 device Bearer / 官网 supabase JWT；试用令牌拒绝；须有效 Pro + Dodo customer。
 * 主路径：扩展 Settings → Dodo portal；兜底：官网一次性 `/login?intent=portal`。
 * return_url 带回定价页轻提示（`billing=portal_return`）。
 */
billingRouter.post('/portal-session', deviceOrSupabaseAuth(), async c => {
  const anon = rejectIfAnonymous(c)
  if (anon) return anon
  const userId = c.get('supabaseUserId')

  let entitlement: Awaited<ReturnType<typeof getSubscriptionStatusOrThrow>>
  try {
    entitlement = await getSubscriptionStatusOrThrow(c.env, userId, { reconcile: false })
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    logErrorMessage('[Billing] portal-session 订阅查询失败', { userId, detail })
    return c.json({ error: 'subscription_status_failed' }, 503)
  }
  if (!entitlement.isPro) {
    info('[Billing] portal-session 拒绝：非 Pro', { userId, status: entitlement.status })
    return c.json({ error: 'not_pro' }, 403)
  }

  let row: Awaited<ReturnType<typeof getLatestUserSubscriptionRow>>
  try {
    row = await getLatestUserSubscriptionRow(c.env, userId)
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    logErrorMessage('[Billing] portal-session 订阅行查询失败', { userId, detail })
    return c.json({ error: 'subscription_status_failed' }, 503)
  }
  const customerId = row?.provider_customer_id?.trim()
  if (!customerId) {
    return c.json({ error: 'no_customer' }, 404)
  }

  info('[Billing] 创建 portal-session', { userId })
  const result = await createDodoPortalSession(
    c.env,
    customerId,
    `${websiteBase(c.env)}/pricing?billing=portal_return`
  )
  if (!result.ok) {
    return c.json(
      { error: result.reason === 'not_configured' ? 'dodo_not_configured' : 'portal_failed' },
      result.reason === 'not_configured' ? 503 : 502
    )
  }
  return c.json({ success: true, data: { portalUrl: result.portalUrl } })
})
