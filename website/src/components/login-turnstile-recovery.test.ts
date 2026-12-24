/**
 * Turnstile 失败须有恢复路径：重试钮 + 不挡 OAuth。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const source = readFileSync(resolve(import.meta.dirname, 'LoginForm.vue'), 'utf8')

describe('LoginForm Turnstile 降级 / 恢复', () => {
  it('失败态露出 retry 并调用 remount', () => {
    expect(source).toContain("turnstileUiState === 'failed'")
    expect(source).toContain('retryTurnstile')
    expect(source).toContain('login.error.turnstileRetry')
    expect(source).toContain('login.error.turnstileLoadFailed')
  })

  it('邮箱发送依赖 ready+token；失败不永久无路径', () => {
    expect(source).toContain("turnstileUiState.value === 'ready'")
    expect(source).toContain("turnstileUiState.value === 'failed'")
    expect(source).toContain('void mountTurnstile()')
  })

  it('OAuth 按钮不依赖 Turnstile token', () => {
    expect(source).toContain("login('google')")
    expect(source).toContain("login('microsoft')")
    expect(source).toMatch(/:disabled="oauthOrConnectBusy"/)
  })
})
