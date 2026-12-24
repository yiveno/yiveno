/**
 * 登录主 CTA 禁用事前提示（UIUX-17）：按实际原因，不用笼统句。
 * 空邮箱不得首屏报 invalidEmail；须失焦/提交。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const source = readFileSync(resolve(import.meta.dirname, 'LoginForm.vue'), 'utf8')

describe('LoginForm primaryCtaDisabledHint（UIUX-17）', () => {
  it('模板在按钮旁渲染事前提示并 aria-describedby', () => {
    expect(source).toContain('primaryCtaDisabledHint')
    expect(source).toContain('login-primary-cta-hint')
    expect(source).toContain('aria-describedby')
  })

  it('按原因分支：邮箱无效 / 验证码未齐 / bot check / turnstile', () => {
    expect(source).toContain('login.error.invalidEmail')
    expect(source).toContain('login.error.otpIncomplete')
    expect(source).toContain('login.error.botCheckPending')
    expect(source).toContain('login.error.turnstileNotConfigured')
    expect(source).toContain('login.error.turnstileLoadFailed')
  })

  it('邮箱校验时机：失焦 / 提交 + shouldShowEmailInvalidHint', () => {
    expect(source).toContain('@blur="onEmailBlur"')
    expect(source).toContain('emailSubmitAttempted')
    expect(source).toContain('shouldShowEmailInvalidHint')
  })

  it('OAuth 失败走 classifyLoginAuthError（带 reasonCode 日志）', () => {
    expect(source).toContain('classifyLoginAuthError')
    expect(source).toContain('reasonCode')
    expect(source).toContain('flashAuthError')
  })
})
