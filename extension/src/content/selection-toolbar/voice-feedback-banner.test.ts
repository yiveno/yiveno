import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  dismissVoiceFeedbackBanner,
  getVoiceFeedbackBannerStyles,
  isVoiceFeedbackBannerMounted,
  showVoiceFeedbackBanner,
  VOICE_FEEDBACK_AUTO_DISMISS_MS,
  VOICE_FEEDBACK_BANNER_COMPONENT_CSS,
  VOICE_FEEDBACK_HOST_ID
} from '@/content/selection-toolbar/voice-feedback-banner'

describe('voice-feedback-banner', () => {
  it('组件样式无硬编码 hex / rgb（走 design token var）', () => {
    expect(VOICE_FEEDBACK_BANNER_COMPONENT_CSS).not.toMatch(/#[0-9a-f]{3,8}/i)
    expect(VOICE_FEEDBACK_BANNER_COMPONENT_CSS).not.toMatch(/rgba?\(/i)
    expect(VOICE_FEEDBACK_BANNER_COMPONENT_CSS).not.toMatch(/hsla?\(/i)
  })

  it('Shadow 样式含 dark + accent 覆盖与按 data-color-scheme 的 color-scheme', () => {
    const styles = getVoiceFeedbackBannerStyles()
    expect(styles).toMatch(/:host\(\[data-color-scheme\s*=\s*['"]dark['"]/)
    expect(styles).toMatch(/:host\(\[data-accent\s*=\s*['"]blue['"]/)
    expect(styles).not.toMatch(/:host\[/)
    expect(styles).not.toContain(':root[')
    expect(styles).toContain('color-scheme: light')
    expect(styles).toContain('color-scheme: dark')
    expect(styles).toContain('var(--surface-raised)')
    expect(VOICE_FEEDBACK_BANNER_COMPONENT_CSS).toContain('var(--on-surface)')
    expect(VOICE_FEEDBACK_BANNER_COMPONENT_CSS).toContain('var(--on-surface-muted)')
    expect(VOICE_FEEDBACK_BANNER_COMPONENT_CSS).toContain('.banner__dismiss:focus-visible')
  })

  beforeEach(() => {
    vi.useFakeTimers()
    dismissVoiceFeedbackBanner()
    document.getElementById(VOICE_FEEDBACK_HOST_ID)?.remove()
  })

  afterEach(() => {
    dismissVoiceFeedbackBanner()
    vi.useRealTimers()
  })

  it('渲染横幅并在自动时长后消失', () => {
    showVoiceFeedbackBanner({
      message: 'No strong match',
      dismissLabel: 'Dismiss',
      title: 'Yiveno'
    })

    expect(isVoiceFeedbackBannerMounted()).toBe(true)
    const host = document.getElementById(VOICE_FEEDBACK_HOST_ID)
    expect(host).toBeTruthy()
    // 定位 / pointer-events 仅 CSS :host / .banner（禁 JS 双写）
    // Chrome 73+：adoptedStyleSheets；无能力时回退 <style>
    const shadow = host?.shadowRoot
    const fallbackCss = shadow?.querySelector('style')?.textContent ?? ''
    const adoptedCss =
      shadow?.adoptedStyleSheets
        ?.map(sheet => {
          try {
            return [...sheet.cssRules].map(rule => rule.cssText).join('\n')
          } catch {
            return ''
          }
        })
        .join('\n') ?? ''
    const shadowCss = adoptedCss || fallbackCss || VOICE_FEEDBACK_BANNER_COMPONENT_CSS
    expect(shadowCss).toMatch(/:host\s*\{[^}]*pointer-events:\s*none/s)
    expect(shadowCss).toMatch(/\.banner\s*\{[^}]*pointer-events:\s*auto/s)
    const banner = host?.shadowRoot?.querySelector('.banner') as HTMLElement | null
    expect(banner?.textContent).toContain('No strong match')

    vi.advanceTimersByTime(VOICE_FEEDBACK_AUTO_DISMISS_MS - 1)
    expect(isVoiceFeedbackBannerMounted()).toBe(true)

    vi.advanceTimersByTime(1)
    expect(isVoiceFeedbackBannerMounted()).toBe(false)
    expect(document.getElementById(VOICE_FEEDBACK_HOST_ID)).toBeNull()
  })

  it('重复触发只留一条横幅', () => {
    showVoiceFeedbackBanner({ message: 'first', dismissLabel: 'Dismiss' })
    showVoiceFeedbackBanner({ message: 'second', dismissLabel: 'Dismiss' })

    const hosts = document.querySelectorAll(`#${VOICE_FEEDBACK_HOST_ID}`)
    expect(hosts.length).toBe(1)
    const message = hosts[0]?.shadowRoot?.querySelector('.banner__message')?.textContent
    expect(message).toBe('second')
  })

  it('点关闭立刻拆除', () => {
    showVoiceFeedbackBanner({ message: 'unclear', dismissLabel: 'Dismiss' })
    const host = document.getElementById(VOICE_FEEDBACK_HOST_ID)
    const dismissBtn = host?.shadowRoot?.querySelector(
      '.banner__dismiss'
    ) as HTMLButtonElement | null
    expect(dismissBtn).toBeTruthy()
    dismissBtn?.click()
    expect(isVoiceFeedbackBannerMounted()).toBe(false)
  })

  it('AUD-13：pointerenter 停表，离开按 remainingMs 续计', () => {
    showVoiceFeedbackBanner({
      message: 'pause me',
      dismissLabel: 'Dismiss',
      autoDismissMs: 4000
    })
    const host = document.getElementById(VOICE_FEEDBACK_HOST_ID)
    const banner = host?.shadowRoot?.querySelector('.banner') as HTMLElement | null
    expect(banner).toBeTruthy()

    vi.advanceTimersByTime(1500)
    banner?.dispatchEvent(new Event('pointerenter'))
    // 停表期间推进不应拆除
    vi.advanceTimersByTime(5000)
    expect(isVoiceFeedbackBannerMounted()).toBe(true)

    banner?.dispatchEvent(new Event('pointerleave'))
    // 续计剩余约 2500ms
    vi.advanceTimersByTime(2499)
    expect(isVoiceFeedbackBannerMounted()).toBe(true)
    vi.advanceTimersByTime(1)
    expect(isVoiceFeedbackBannerMounted()).toBe(false)
  })
})
