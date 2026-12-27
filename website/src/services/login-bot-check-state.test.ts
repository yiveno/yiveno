/**
 * 登录 bot check 状态机契约：秒过、需交互、加载失败重试、持续失败引导 OAuth、重发同路径。
 */
import { describe, expect, it } from 'vitest'
import {
  BOT_CHECK_MAX_LOAD_ATTEMPTS,
  initialBotCheckState,
  isEmailSendCtaEnabled,
  reduceBotCheck,
  shouldAutoRetryBotCheckLoad,
  shouldGuideOAuthAfterBotCheck
} from './login-bot-check-state'

describe('login-bot-check-state', () => {
  it('秒过发码：click → load → token → issued', () => {
    let s = initialBotCheckState(true)
    s = reduceBotCheck(s, { type: 'click_send' })
    expect(s.phase).toBe('checking')
    s = reduceBotCheck(s, { type: 'load_start' })
    s = reduceBotCheck(s, { type: 'load_ok' })
    expect(s.phase).toBe('checking')
    s = reduceBotCheck(s, { type: 'token', present: true })
    expect(s).toMatchObject({ phase: 'issued', hasToken: true })
    expect(isEmailSendCtaEnabled({ emailValid: true, busy: false, phase: s.phase })).toBe(true)
  })

  it('需交互：load_ok 无 token 保持 checking，交互后 issued', () => {
    let s = initialBotCheckState(true)
    s = reduceBotCheck(s, { type: 'click_send' })
    s = reduceBotCheck(s, { type: 'load_start' })
    s = reduceBotCheck(s, { type: 'load_ok' })
    expect(s.phase).toBe('checking')
    expect(s.hasToken).toBe(false)
    s = reduceBotCheck(s, { type: 'token', present: true })
    expect(s.phase).toBe('issued')
  })

  it('加载失败自动重试成功', () => {
    let s = initialBotCheckState(true)
    s = reduceBotCheck(s, { type: 'click_send' })
    s = reduceBotCheck(s, { type: 'load_start' })
    s = reduceBotCheck(s, { type: 'load_fail' })
    expect(s.phase).toBe('failed')
    expect(shouldAutoRetryBotCheckLoad(s)).toBe(true)
    s = reduceBotCheck(s, { type: 'load_start' })
    s = reduceBotCheck(s, { type: 'load_ok' })
    s = reduceBotCheck(s, { type: 'token', present: true })
    expect(s.phase).toBe('issued')
  })

  it('持续失败引导 OAuth（exhausted）', () => {
    let s = initialBotCheckState(true)
    for (let i = 0; i < BOT_CHECK_MAX_LOAD_ATTEMPTS; i++) {
      s = reduceBotCheck(s, { type: 'click_send' })
      s = reduceBotCheck(s, { type: 'load_start' })
      s = reduceBotCheck(s, { type: 'load_fail' })
    }
    expect(s.phase).toBe('exhausted')
    expect(shouldGuideOAuthAfterBotCheck(s)).toBe(true)
    expect(shouldAutoRetryBotCheckLoad(s)).toBe(false)
    expect(isEmailSendCtaEnabled({ emailValid: true, busy: false, phase: s.phase })).toBe(false)
  })

  it('重发同路径：reset_after_send 后可再 click_send', () => {
    let s = initialBotCheckState(true)
    s = reduceBotCheck(s, { type: 'click_send' })
    s = reduceBotCheck(s, { type: 'load_start' })
    s = reduceBotCheck(s, { type: 'load_ok' })
    s = reduceBotCheck(s, { type: 'token', present: true })
    s = reduceBotCheck(s, { type: 'reset_after_send' })
    expect(s).toMatchObject({ phase: 'ready', hasToken: false })
    s = reduceBotCheck(s, { type: 'click_send' })
    expect(s.phase).toBe('checking')
  })

  it('主按钮只按邮箱：idle/ready/checking 均可点（非 skipped/exhausted）', () => {
    expect(isEmailSendCtaEnabled({ emailValid: true, busy: false, phase: 'idle' })).toBe(true)
    expect(isEmailSendCtaEnabled({ emailValid: true, busy: false, phase: 'ready' })).toBe(true)
    expect(isEmailSendCtaEnabled({ emailValid: false, busy: false, phase: 'idle' })).toBe(false)
    expect(isEmailSendCtaEnabled({ emailValid: true, busy: true, phase: 'idle' })).toBe(false)
  })

  it('未配置 → skipped → 引导 OAuth', () => {
    const s = initialBotCheckState(false)
    expect(s.phase).toBe('skipped')
    expect(shouldGuideOAuthAfterBotCheck(s)).toBe(true)
  })
})
