import type { Provider, Session } from '@supabase/supabase-js'
import {
  EMAIL_OTP_LENGTH,
  isCompleteOtpCode,
  isValidEmail,
  normalizeEmail,
  normalizeOtpCode
} from './auth-email'
import { getSupabase } from './supabase'

export type { LoginAuthReasonCode, ClassifiedLoginAuthError } from './login-auth-error'
export { classifyLoginAuthError, mapAuthUserError } from './login-auth-error'

const providerMap: Record<'google' | 'microsoft', Provider> = {
  google: 'google',
  microsoft: 'azure'
}

/** 官网登录回调（OAuth / 邮件 magic link 共用）。Connect pending 靠 sessionStorage 扛过离页。 */
function authCallbackUrl(): string {
  return `${window.location.origin}/auth/callback`
}

export async function getSession(): Promise<Session | null> {
  const supabase = await getSupabase()
  const { data } = await supabase.auth.getSession()
  return data.session
}

/**
 * 清除**本浏览器**官网 Supabase 会话。
 * 使用 `local`：不撤销其它设备 / 扩展已铸造的独立 refresh。
 * **不**通知扩展退登（官网退出 ≠ 扩展退出；官网已无常驻登录态桥）。
 */
export async function signOut(): Promise<void> {
  const supabase = await getSupabase()
  const { error } = await supabase.auth.signOut({ scope: 'local' })
  if (error) throw error
}

export async function signInWithOAuth(provider: 'google' | 'microsoft') {
  const supabase = await getSupabase()
  /**
   * Azure：Supabase 强制要求 email；官方文档要求 scopes 含 `email`，
   * 否则回调报 Error getting user email from external provider。
   * @see https://supabase.com/docs/guides/auth/social-login/auth-azure
   *
   * prompt=select_account：每次弹出账号选择，避免 Google/Microsoft 静默沿用上次账号。
   */
  const scopes = provider === 'microsoft' ? 'email openid profile offline_access' : undefined
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: providerMap[provider],
    options: {
      redirectTo: authCallbackUrl(),
      queryParams: {
        prompt: 'select_account'
      },
      ...(scopes ? { scopes } : {})
    }
  })
  if (error) throw error
  // 正常会导航离开；若仍返回且无 url，视为跳转未发起
  if (!data?.url) {
    throw new Error('oauth redirect blocked: missing url')
  }
  return data
}

/**
 * 向邮箱发送登录 OTP（及模板中的 magic link，若已配置）。
 * 成功后须由用户输入邮件中的验证码，再调 `verifyEmailOtp`；
 * 若用户点邮件内链接，则落 `/auth/callback`（与 OAuth 同收尾）。
 *
 * 运维前提：Supabase Auth → Email 已启用；邮件模板含 `{{ .Token }}`；
 * 生产建议自建 SMTP（大陆投递）。
 */
export async function signInWithEmailOtp(
  rawEmail: string,
  captchaToken?: string
): Promise<{ email: string }> {
  const email = normalizeEmail(rawEmail)
  if (!isValidEmail(email)) {
    throw new Error('Enter a valid email address.')
  }
  const token = captchaToken?.trim() || ''
  if (!token) {
    throw new Error('Complete the bot check before requesting a code.')
  }
  const supabase = await getSupabase()
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: authCallbackUrl(),
      shouldCreateUser: true,
      captchaToken: token
    }
  })
  if (error) throw error
  return { email }
}

/**
 * 校验邮件 OTP，在本页建立官网 session（不离开 `/login`）。
 * 成功后调用方按 connect / next /account 收尾（与 OAuth 回调同优先级）。
 */
export async function verifyEmailOtp(rawEmail: string, rawToken: string): Promise<Session> {
  const email = normalizeEmail(rawEmail)
  const token = normalizeOtpCode(rawToken)
  if (!isValidEmail(email)) {
    throw new Error('Enter a valid email address.')
  }
  if (!isCompleteOtpCode(token)) {
    throw new Error(`Enter the ${EMAIL_OTP_LENGTH}-digit code from your email.`)
  }
  const supabase = await getSupabase()
  const { data, error } = await supabase.auth.verifyOtp({
    email,
    token,
    type: 'email'
  })
  if (error) throw error
  if (!data.session?.user?.id) {
    throw new Error('Sign-in did not finish. Please try again.')
  }
  return data.session
}
