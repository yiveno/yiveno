/**
 * 登录失败归因：reasonCode 给日志/探针；用户文案只说结果、不说机制。
 */

import { t } from '../i18n/t'

/** 可归因登录失败码（闭集）。 */
export type LoginAuthReasonCode =
  | 'supabase_not_configured' // 官网缺 PUBLIC_SUPABASE_ANON_KEY 等
  | 'oauth_provider_error' // 提供商 / GoTrue OAuth 拒
  | 'oauth_redirect_blocked' // 跳转被拦或未拿到 URL
  | 'network_unreachable' // 网络不可达
  | 'captcha_failed' // 人机验证未过
  | 'email_invalid' // 邮箱格式
  | 'email_send_failed' // 发信失败
  | 'rate_limited' // 频控
  | 'otp_invalid' // 验证码无效/过期
  | 'session_incomplete' // 验码后无 session
  | 'unknown' // 未归类

export type ClassifiedLoginAuthError = {
  reasonCode: LoginAuthReasonCode
  /** 用户可见短句（i18n） */
  message: string
}

function rawMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  return String(err || '')
}

/**
 * 将 GoTrue / 配置 / 网络错误压成 reasonCode + 用户文案。
 * 细节只打 console；文案禁止堆栈 / 配置键名。
 */
export function classifyLoginAuthError(
  err: unknown,
  fallbackMessage: string = t('login.error.generic')
): ClassifiedLoginAuthError {
  const message = rawMessage(err)
  const lower = message.toLowerCase()

  if (
    lower.includes('public_supabase_anon_key') ||
    lower.includes('supabase_anon_key') ||
    lower.includes('supabase 未配置') ||
    lower.includes('not configured')
  ) {
    return {
      reasonCode: 'supabase_not_configured',
      message: t('login.error.supabaseNotConfigured')
    }
  }

  if (lower.includes('captcha') || lower.includes('bot check')) {
    return { reasonCode: 'captcha_failed', message: t('login.error.captcha') }
  }

  if (
    lower.includes('error sending') ||
    lower.includes('sending magic link') ||
    lower.includes('unexpected_failure')
  ) {
    return { reasonCode: 'email_send_failed', message: t('login.error.sendEmailFailed') }
  }

  if (lower.includes('rate limit') || lower.includes('security purposes')) {
    return { reasonCode: 'rate_limited', message: t('login.error.rateLimited') }
  }

  if (
    lower.includes('otp_expired') ||
    lower.includes('otp_disabled') ||
    lower.includes('token has expired') ||
    lower.includes('token is invalid') ||
    lower.includes('invalid otp') ||
    lower.includes('expired otp')
  ) {
    return { reasonCode: 'otp_invalid', message: t('login.error.otpInvalid') }
  }

  if (lower.includes('valid email') || lower.includes('email address')) {
    return { reasonCode: 'email_invalid', message: t('login.error.invalidEmail') }
  }

  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('load failed') ||
    lower.includes('ecconnrefused') ||
    lower.includes('enotfound')
  ) {
    return { reasonCode: 'network_unreachable', message: t('login.error.networkUnreachable') }
  }

  if (lower.includes('oauth redirect blocked') || lower.includes('missing url')) {
    return { reasonCode: 'oauth_redirect_blocked', message: t('login.error.oauthRedirectBlocked') }
  }

  if (
    lower.includes('provider') ||
    lower.includes('oauth') ||
    lower.includes('azure') ||
    lower.includes('google')
  ) {
    return { reasonCode: 'oauth_provider_error', message: t('login.error.oauthError') }
  }

  if (lower.includes('sign-in did not finish') || lower.includes("didn't finish")) {
    return { reasonCode: 'session_incomplete', message: t('login.error.noToken') }
  }

  if (!message) {
    return { reasonCode: 'unknown', message: fallbackMessage }
  }

  console.warn('[auth] unclassified provider error', { reasonCode: 'unknown', detail: message })
  return { reasonCode: 'unknown', message: fallbackMessage }
}

/** @deprecated 兼容旧调用；新路径用 classifyLoginAuthError */
export function mapAuthUserError(
  err: unknown,
  fallback: string = t('login.error.generic')
): string {
  return classifyLoginAuthError(err, fallback).message
}
