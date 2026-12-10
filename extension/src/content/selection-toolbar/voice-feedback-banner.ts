/**
 * 语音快捷键页内反馈横幅（Shadow DOM）。
 * 挂在划词 content script 同通道；不抢焦点；重复触发替换旧横幅。
 * 自动消失：pointerenter / focusin 停表，离开按 remainingMs 续计（对齐 Toast / capture-echo）。
 */

import accentCss from '@yiveno/design-tokens/css/accent.css?raw'
import brandCss from '@yiveno/design-tokens/css/brand.css?raw'
import darkCss from '@yiveno/design-tokens/css/dark.css?raw'
import semanticColorsCss from '@yiveno/design-tokens/css/semantic-colors.css?raw'

import { remainingEchoCollapseMs } from '@/core/recall/capture-echo-ui'
import voiceFeedbackBannerComponentCss from '@/content/selection-toolbar/voice-feedback-banner-component.css?raw'
import { scopeDesignTokensToShadowHost } from '@/content/selection-toolbar/selection-toolbar-shadow-styles'
import { applyAccentPreferenceToElement } from '@/infrastructure/ui/color-mode/apply-accent-preference'
import { applyColorSchemeToElement } from '@/infrastructure/ui/color-mode/apply-color-scheme'
import { DEFAULT_ACCENT_PREFERENCE, type AccentPreference } from '@/core/settings/accent-preference'
import { resolveEffectiveColorScheme, type ColorModePreference } from '@/core/settings/color-mode'

export const VOICE_FEEDBACK_HOST_ID = 'yiveno-voice-feedback-host' as const

/** 自动消失时长（毫秒）。 */
export const VOICE_FEEDBACK_AUTO_DISMISS_MS = 6_000

/**
 * 语音横幅组件样式（仅 var()；供契约测试与 Shadow 注入）。
 * 权威文件：voice-feedback-banner-component.css（已纳入 stylelint 的 src css 覆盖）。
 */
export const VOICE_FEEDBACK_BANNER_COMPONENT_CSS = voiceFeedbackBannerComponentCss

let activeHost: HTMLElement | null = null
let dismissTimer: ReturnType<typeof setTimeout> | null = null
/** 当前倒计时截止；暂停后清掉，改存 remainingMs */
let dismissDeadlineMs: number | null = null
/** 悬停/聚焦暂停时的剩余毫秒 */
let dismissRemainingMs = VOICE_FEEDBACK_AUTO_DISMISS_MS
/** 暂停引用计数（pointerenter + focusin 可叠） */
let dismissPauseDepth = 0

/** 组装 Shadow 内样式（token + dark + accent 覆盖 + 组件）。 */
export function getVoiceFeedbackBannerStyles(): string {
  return [
    scopeDesignTokensToShadowHost(brandCss),
    scopeDesignTokensToShadowHost(semanticColorsCss),
    scopeDesignTokensToShadowHost(darkCss),
    scopeDesignTokensToShadowHost(accentCss),
    VOICE_FEEDBACK_BANNER_COMPONENT_CSS
  ].join('\n')
}

function clearDismissTimer(): void {
  if (dismissTimer !== null) {
    clearTimeout(dismissTimer)
    dismissTimer = null
  }
}

function armDismissTimer(ms: number): void {
  clearDismissTimer()
  const remaining = Math.max(0, ms)
  dismissRemainingMs = remaining
  if (remaining === 0) {
    dismissDeadlineMs = null
    dismissVoiceFeedbackBanner()
    return
  }
  const deadline = Date.now() + remaining
  dismissDeadlineMs = deadline
  dismissTimer = setTimeout(() => {
    dismissTimer = null
    dismissDeadlineMs = null
    dismissRemainingMs = 0
    dismissPauseDepth = 0
    dismissVoiceFeedbackBanner()
  }, remaining)
}

/** 悬停 / 聚焦：暂停自动消失倒计时。 */
function pauseDismissTimer(): void {
  dismissPauseDepth += 1
  if (dismissPauseDepth > 1) {
    return
  }
  dismissRemainingMs = remainingEchoCollapseMs({
    nowMs: Date.now(),
    deadlineMs: dismissDeadlineMs,
    fullMs: dismissRemainingMs
  })
  clearDismissTimer()
  dismissDeadlineMs = null
}

/** 移出 / 失焦：按剩余毫秒续计。 */
function resumeDismissTimer(): void {
  if (dismissPauseDepth <= 0) {
    return
  }
  dismissPauseDepth -= 1
  if (dismissPauseDepth > 0) {
    return
  }
  armDismissTimer(dismissRemainingMs)
}

/** 拆除当前横幅（若有）。 */
export function dismissVoiceFeedbackBanner(): void {
  clearDismissTimer()
  dismissDeadlineMs = null
  dismissRemainingMs = VOICE_FEEDBACK_AUTO_DISMISS_MS
  dismissPauseDepth = 0
  activeHost?.remove()
  activeHost = null
}

/**
 * 在页面顶部居中展示语音反馈横幅。
 * 重复调用会先拆旧再挂新；不 focus 任何控件。
 */
export function showVoiceFeedbackBanner(input: {
  message: string
  dismissLabel: string
  title?: string
  autoDismissMs?: number
  doc?: Document
  /** 颜色模式偏好；缺省按 system（跟媒体）。 */
  colorModePreference?: ColorModePreference
  /** Accent 预设；缺省 sage。 */
  accentPreference?: AccentPreference
}): void {
  const doc = input.doc ?? document
  dismissVoiceFeedbackBanner()

  const host = doc.createElement('div')
  host.id = VOICE_FEEDBACK_HOST_ID
  // host 本身不接事件，避免挡页面；仅 banner 本体 pointer-events: auto
  host.style.pointerEvents = 'none'
  host.style.position = 'fixed'
  host.style.top = '16px'
  host.style.left = '50%'
  host.style.transform = 'translateX(-50%)'
  host.style.zIndex = '2147483647'
  const prefersDark =
    typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)').matches : false
  applyColorSchemeToElement(
    host,
    resolveEffectiveColorScheme(input.colorModePreference ?? 'system', prefersDark)
  )
  applyAccentPreferenceToElement(host, input.accentPreference ?? DEFAULT_ACCENT_PREFERENCE)
  const shadow = host.attachShadow({ mode: 'open' })

  const style = doc.createElement('style')
  style.textContent = getVoiceFeedbackBannerStyles()

  const banner = doc.createElement('div')
  banner.className = 'banner'
  banner.setAttribute('role', 'status')
  banner.setAttribute('aria-live', 'polite')
  banner.style.pointerEvents = 'auto'

  const body = doc.createElement('div')
  body.className = 'banner__body'

  if (input.title?.trim()) {
    const titleEl = doc.createElement('p')
    titleEl.className = 'banner__title'
    titleEl.textContent = input.title.trim()
    body.appendChild(titleEl)
  }

  const messageEl = doc.createElement('p')
  messageEl.className = 'banner__message'
  messageEl.textContent = input.message
  body.appendChild(messageEl)

  const dismissBtn = doc.createElement('button')
  dismissBtn.type = 'button'
  dismissBtn.className = 'banner__dismiss'
  dismissBtn.setAttribute('aria-label', input.dismissLabel)
  dismissBtn.textContent = '×'
  dismissBtn.addEventListener('click', () => {
    dismissVoiceFeedbackBanner()
  })

  banner.addEventListener('pointerenter', pauseDismissTimer)
  banner.addEventListener('pointerleave', resumeDismissTimer)
  banner.addEventListener('focusin', pauseDismissTimer)
  banner.addEventListener('focusout', event => {
    const next = event.relatedTarget
    if (next instanceof Node && banner.contains(next)) {
      return
    }
    resumeDismissTimer()
  })

  banner.append(body, dismissBtn)
  shadow.append(style, banner)
  doc.documentElement.appendChild(host)
  activeHost = host

  const ms = input.autoDismissMs ?? VOICE_FEEDBACK_AUTO_DISMISS_MS
  armDismissTimer(ms)
}

/** 仅测试：当前是否仍挂着横幅 host。 */
export function isVoiceFeedbackBannerMounted(doc: Document = document): boolean {
  return Boolean(doc.getElementById(VOICE_FEEDBACK_HOST_ID)) || activeHost?.isConnected === true
}
