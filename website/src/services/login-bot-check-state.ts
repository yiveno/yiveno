/**
 * 登录页 Email OTP 前人机验证状态机。
 * 主按钮只按邮箱高亮；点击后触发/等待 Turnstile；加载失败自动重试；多次失败引导 OAuth。
 */

/** 含首次，共 3 次加载机会（失败后自动再试 2 次） */
export const BOT_CHECK_MAX_LOAD_ATTEMPTS = 3

export type BotCheckPhase =
  'idle' | 'loading' | 'ready' | 'issued' | 'checking' | 'failed' | 'exhausted' | 'skipped'

export type BotCheckState = {
  phase: BotCheckPhase
  loadAttempts: number
  hasToken: boolean
}

export type BotCheckEvent =
  | { type: 'click_send' }
  | { type: 'load_start' }
  | { type: 'load_ok' }
  | { type: 'token'; present: boolean }
  | { type: 'load_fail' }
  | { type: 'reset_after_send' }
  | { type: 'manual_retry' }
  | { type: 'skip_unconfigured' }

export function initialBotCheckState(configured: boolean): BotCheckState {
  return configured
    ? { phase: 'idle', loadAttempts: 0, hasToken: false }
    : { phase: 'skipped', loadAttempts: 0, hasToken: false }
}

export function reduceBotCheck(state: BotCheckState, event: BotCheckEvent): BotCheckState {
  if (state.phase === 'skipped' && event.type !== 'skip_unconfigured') {
    return state
  }

  switch (event.type) {
    case 'skip_unconfigured':
      return { phase: 'skipped', loadAttempts: state.loadAttempts, hasToken: false }

    case 'click_send':
      if (state.phase === 'exhausted' || state.phase === 'skipped') return state
      if (state.hasToken && (state.phase === 'issued' || state.phase === 'ready')) {
        return { ...state, phase: 'issued', hasToken: true }
      }
      return { ...state, phase: 'checking' }

    case 'load_start':
      if (state.phase === 'exhausted' || state.phase === 'skipped') return state
      return {
        phase: state.phase === 'checking' ? 'checking' : 'loading',
        loadAttempts: state.loadAttempts + 1,
        hasToken: false
      }

    case 'load_ok':
      if (state.phase === 'exhausted' || state.phase === 'skipped') return state
      return {
        ...state,
        phase: state.hasToken ? 'issued' : state.phase === 'checking' ? 'checking' : 'ready',
        hasToken: state.hasToken
      }

    case 'token':
      if (state.phase === 'exhausted' || state.phase === 'skipped') return state
      if (!event.present) {
        return {
          ...state,
          hasToken: false,
          phase: state.phase === 'checking' ? 'checking' : 'ready'
        }
      }
      return { ...state, hasToken: true, phase: 'issued' }

    case 'load_fail': {
      if (state.phase === 'skipped') return state
      const attempts = Math.max(1, state.loadAttempts)
      if (attempts >= BOT_CHECK_MAX_LOAD_ATTEMPTS) {
        return { phase: 'exhausted', loadAttempts: attempts, hasToken: false }
      }
      return { phase: 'failed', loadAttempts: attempts, hasToken: false }
    }

    case 'manual_retry':
      if (state.phase === 'skipped') return state
      return { phase: 'idle', loadAttempts: 0, hasToken: false }

    case 'reset_after_send':
      if (state.phase === 'skipped' || state.phase === 'exhausted') {
        return { ...state, hasToken: false }
      }
      return { phase: 'ready', loadAttempts: state.loadAttempts, hasToken: false }

    default:
      return state
  }
}

/** 发码主按钮：仅邮箱格式 + 非忙碌；不因 Turnstile 未就绪而灰掉。 */
export function isEmailSendCtaEnabled(input: {
  emailValid: boolean
  busy: boolean
  phase: BotCheckPhase
}): boolean {
  if (!input.emailValid || input.busy) return false
  if (input.phase === 'skipped' || input.phase === 'exhausted') return false
  return true
}

export function shouldAutoRetryBotCheckLoad(state: BotCheckState): boolean {
  return state.phase === 'failed' && state.loadAttempts < BOT_CHECK_MAX_LOAD_ATTEMPTS
}

export function shouldGuideOAuthAfterBotCheck(state: BotCheckState): boolean {
  return state.phase === 'exhausted' || state.phase === 'skipped'
}
