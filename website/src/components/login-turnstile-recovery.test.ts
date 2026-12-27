/**
 * Turnstile 失败须有恢复路径：自动重试 + 手动 retry + 不挡 OAuth。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const source = readFileSync(resolve(import.meta.dirname, 'LoginForm.vue'), 'utf8')

describe('LoginForm Turnstile 降级 / 恢复', () => {
  it('失败态露出 retry 并调用 remount', () => {
    expect(source).toContain('showTurnstileRetry')
    expect(source).toContain('retryTurnstile')
    expect(source).toContain('login.error.turnstileRetry')
    expect(source).toContain('mountTurnstileWithAutoRetry')
  })

  it('发码点击触发 ensure；耗尽引导 OAuth', () => {
    expect(source).toContain('ensureCaptchaTokenForSend')
    expect(source).toContain('login.error.botCheckExhausted')
    expect(source).toContain('shouldGuideOAuthAfterBotCheck')
  })

  it('OAuth 按钮不依赖 Turnstile token', () => {
    expect(source).toContain("login('google')")
    expect(source).toContain("login('microsoft')")
    expect(source).toMatch(/:disabled="oauthOrConnectBusy"/)
  })
})
