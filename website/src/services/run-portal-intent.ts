/**
 * `/login?intent=portal`：一次性登录 → 换 portalUrl → local signOut → 跳 Dodo Portal。
 * 失败则清会话并回定价页带诚实提示。
 */

import { signOut } from './auth'
import { consumeAuthReturn } from './auth-return'
import { createPortalSession } from './billing'

export type RunPortalIntentResult =
  | { status: 'redirected' } // 已 assign portalUrl
  | { status: 'failed'; reason: 'not_pro' | 'no_customer' | 'failed' } // 已 signOut；调用方跳定价提示

/**
 * 用当前官网 session 兑 portal；无论成败都先清掉 intent，再 local signOut。
 */
export async function runPortalIntentAfterSignIn(
  accessToken: string
): Promise<RunPortalIntentResult> {
  consumeAuthReturn()
  const result = await createPortalSession(accessToken)
  try {
    await signOut()
  } catch (err) {
    console.warn('[PortalIntent] local signOut 失败', err)
  }

  if (result.status === 'ok') {
    console.warn('[PortalIntent] 已兑 portalUrl，跳转 Dodo Portal')
    window.location.assign(result.portalUrl)
    return { status: 'redirected' }
  }

  console.warn('[PortalIntent] 兑 portal 失败', result.status)
  return {
    status: 'failed',
    reason:
      result.status === 'not_pro' || result.status === 'no_customer' ? result.status : 'failed'
  }
}

/** 失败回跳定价页 query（与 portal_return 轻提示区分） */
export function buildPortalFailedHref(reason: 'not_pro' | 'no_customer' | 'failed'): string {
  const params = new URLSearchParams()
  params.set('billing', 'portal_failed')
  params.set('reason', reason)
  return `/pricing?${params.toString()}`
}
