/**
 * 登录主 CTA 禁用事前提示（UIUX-17）：邮箱/码区原因；bot check 走 toast 不占文档流。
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

  it('文档流提示仅邮箱/码区/未配置/耗尽；bot check 等待不占文档流', () => {
    expect(source).toContain('login.error.invalidEmail')
    expect(source).toContain('login.error.otpIncomplete')
    expect(source).toContain('login.error.turnstileNotConfigured')
    expect(source).toContain('login.error.botCheckExhausted')
    // 等待提示改走粘性 toast
    expect(source).toContain("toast.info(t('login.toast.botCheckPending'), 0)")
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
