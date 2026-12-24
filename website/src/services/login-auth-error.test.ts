import { describe, expect, it } from 'vitest'

import { classifyLoginAuthError } from './login-auth-error'

describe('classifyLoginAuthError', () => {
  it('缺 anon 配置 → supabase_not_configured', () => {
    const r = classifyLoginAuthError(new Error('PUBLIC_SUPABASE_ANON_KEY 未配置'))
    expect(r.reasonCode).toBe('supabase_not_configured')
    expect(r.message.length).toBeGreaterThan(0)
    expect(r.message.toLowerCase()).not.toContain('anon')
  })

  it('oauth redirect blocked → oauth_redirect_blocked', () => {
    const r = classifyLoginAuthError(new Error('oauth redirect blocked: missing url'))
    expect(r.reasonCode).toBe('oauth_redirect_blocked')
  })

  it('provider / oauth 字样 → oauth_provider_error', () => {
    const r = classifyLoginAuthError(new Error('OAuth provider error from google'))
    expect(r.reasonCode).toBe('oauth_provider_error')
  })

  it('captcha → captcha_failed', () => {
    const r = classifyLoginAuthError(new Error('captcha_failed'))
    expect(r.reasonCode).toBe('captcha_failed')
  })

  it('network → network_unreachable', () => {
    const r = classifyLoginAuthError(new Error('Failed to fetch'))
    expect(r.reasonCode).toBe('network_unreachable')
  })

  it('未归类仍有 fallback 文案', () => {
    const r = classifyLoginAuthError(new Error('weird-backend-xyz'), 'fallback-msg')
    expect(r.reasonCode).toBe('unknown')
    expect(r.message).toBe('fallback-msg')
  })
})
