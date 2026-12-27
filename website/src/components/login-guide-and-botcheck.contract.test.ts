/**
 * 批次 login-guide-and-botcheck-ux：引导四入口 + bot check 点击触发 + 粘性 toast 源契约。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const source = readFileSync(resolve(import.meta.dirname, 'LoginForm.vue'), 'utf8')

describe('LoginForm 引导页四入口', () => {
  it('安装扩展 + 账单门户 + 定价 + 首页', () => {
    expect(source).toContain('login.tool_guide.install')
    expect(source).toContain('openPortalFromGuide')
    expect(source).toContain('login.tool_guide.portal')
    expect(source).toContain('login.tool_guide.pricing')
    expect(source).toContain('login.tool_guide.home')
    expect(source).toContain("buildLoginHref('/pricing', 'portal')")
  })

  it('参数残缺 / 意图过期 / replaceState 拼回', () => {
    expect(source).toContain('isIncompleteConnectQuery')
    expect(source).toContain('login.error.connectParamsIncomplete')
    expect(source).toContain('login.error.intentExpired')
    expect(source).toContain('planLoginUrlIntentRestore')
    expect(source).toContain('restoreIntentQueryFromSession')
  })

  it('错误 toast 粘性：flashError holdMs=0；下一次操作 clearStickyErrorToasts', () => {
    expect(source).toContain('clearStickyErrorToasts')
    expect(source).toContain('toast.dismissSticky')
    expect(source).toContain('toast.error(message, 0)')
    expect(source).toContain('toast.error(classified.message, 0)')
    // 残缺参走 flashError → 粘性
    expect(source).toContain("flashError(t('login.error.connectParamsIncomplete'))")
  })
})

describe('LoginForm bot-check UX', () => {
  it('主按钮按邮箱高亮；点击 ensureCaptchaToken；checking 态', () => {
    expect(source).toContain('isEmailSendCtaEnabled')
    expect(source).toContain('ensureCaptchaTokenForSend')
    expect(source).toContain('login.cta.checking')
    expect(source).toContain('botCheckBusy')
    expect(source).not.toContain("turnstileUiState.value === 'ready'")
  })

  it('等待走粘性 toast；完成消失或转错误（错误仍粘性）', () => {
    expect(source).toContain("toast.info(t('login.toast.botCheckPending'), 0)")
    expect(source).toContain('dismissWaitToast')
    expect(source).toContain('failWaitToast')
    expect(source).toContain("toast.update(pendingWaitToastId, 'error', message, 0)")
    expect(source).toContain('mountTurnstileWithAutoRetry')
    expect(source).toContain('login.error.botCheckExhausted')
  })

  it('重发与发码同路径走 ensureCaptchaTokenForSend', () => {
    const resendIdx = source.indexOf('async function resendEmailCode')
    const resendBlock = source.slice(resendIdx, resendIdx + 800)
    expect(resendBlock).toContain('ensureCaptchaTokenForSend')
  })
})
