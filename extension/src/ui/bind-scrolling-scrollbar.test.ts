/**
 * 滚动条状态机：停留 → 分步淡出 → 静止；邻近仅 idle 唤醒；淡出不闪。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  SCROLLING_SCROLLBAR_CLASS,
  SCROLLING_SCROLLBAR_FADING_CLASS,
  SCROLLING_SCROLLBAR_FADE_MS,
  SCROLLING_SCROLLBAR_HIDE_MS,
  SCROLLING_SCROLLBAR_PROXIMITY_PX,
  SCROLLING_SCROLLBAR_THUMB_BG_VAR,
  bindScrollingScrollbarIndicator,
  getScrollbarPhaseForTest,
  isScrollbarProximity,
  resolveScrollTarget
} from '@/ui/bind-scrolling-scrollbar'

describe('bindScrollingScrollbarIndicator', () => {
  let unbind: (() => void) | null = null
  let scroller: HTMLElement

  beforeEach(() => {
    vi.useFakeTimers()
    scroller = document.createElement('div')
    scroller.style.overflowY = 'auto'
    Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: 400 })
    Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: 100 })
    scroller.getBoundingClientRect = () =>
      ({
        top: 0,
        bottom: 200,
        left: 0,
        right: 300,
        width: 300,
        height: 200,
        x: 0,
        y: 0,
        toJSON: () => ({})
      }) as DOMRect
    document.body.appendChild(scroller)
    unbind = bindScrollingScrollbarIndicator(document)
  })

  afterEach(() => {
    unbind?.()
    unbind = null
    scroller.remove()
    vi.useRealTimers()
  })

  it('常量：停留 2200ms、淡出 700ms、邻近带 24px', () => {
    expect(SCROLLING_SCROLLBAR_HIDE_MS).toBe(2200)
    expect(SCROLLING_SCROLLBAR_FADE_MS).toBe(700)
    expect(SCROLLING_SCROLLBAR_PROXIMITY_PX).toBe(24)
  })

  it('scroll → 停留 → 淡出 class → 静止；淡出期仍有 is-scrolling', () => {
    scroller.dispatchEvent(new Event('scroll', { bubbles: true }))
    expect(getScrollbarPhaseForTest(scroller)).toBe('dwelling')
    expect(scroller.classList.contains(SCROLLING_SCROLLBAR_CLASS)).toBe(true)

    vi.advanceTimersByTime(SCROLLING_SCROLLBAR_HIDE_MS - 1)
    expect(scroller.classList.contains(SCROLLING_SCROLLBAR_CLASS)).toBe(true)
    expect(scroller.classList.contains(SCROLLING_SCROLLBAR_FADING_CLASS)).toBe(false)

    vi.advanceTimersByTime(1)
    expect(getScrollbarPhaseForTest(scroller)).toBe('fading')
    expect(scroller.classList.contains(SCROLLING_SCROLLBAR_CLASS)).toBe(true)
    expect(scroller.classList.contains(SCROLLING_SCROLLBAR_FADING_CLASS)).toBe(true)
    expect(scroller.style.getPropertyValue(SCROLLING_SCROLLBAR_THUMB_BG_VAR)).toBeTruthy()

    vi.advanceTimersByTime(SCROLLING_SCROLLBAR_FADE_MS + 50)
    expect(getScrollbarPhaseForTest(scroller)).toBe('idle')
    expect(scroller.classList.contains(SCROLLING_SCROLLBAR_CLASS)).toBe(false)
    expect(scroller.classList.contains(SCROLLING_SCROLLBAR_FADING_CLASS)).toBe(false)
    expect(scroller.style.getPropertyValue(SCROLLING_SCROLLBAR_THUMB_BG_VAR)).toBe('')
  })

  it('resolveScrollTarget：Document → scrollingElement/documentElement；Element 原样', () => {
    expect(resolveScrollTarget(scroller)).toBe(scroller)
    const fromDoc = resolveScrollTarget(document)
    expect(fromDoc === document.scrollingElement || fromDoc === document.documentElement).toBe(true)
    expect(resolveScrollTarget(null)).toBeNull()
  })

  it('连续 scroll 重置停留计时', () => {
    scroller.dispatchEvent(new Event('scroll', { bubbles: true }))
    vi.advanceTimersByTime(SCROLLING_SCROLLBAR_HIDE_MS - 100)
    scroller.dispatchEvent(new Event('scroll', { bubbles: true }))
    vi.advanceTimersByTime(SCROLLING_SCROLLBAR_HIDE_MS - 100)
    expect(scroller.classList.contains(SCROLLING_SCROLLBAR_CLASS)).toBe(true)
    expect(scroller.classList.contains(SCROLLING_SCROLLBAR_FADING_CLASS)).toBe(false)
    vi.advanceTimersByTime(100)
    expect(getScrollbarPhaseForTest(scroller)).toBe('fading')
  })

  it('淡出中邻近不唤醒、不重新加亮', () => {
    scroller.dispatchEvent(new Event('scroll', { bubbles: true }))
    vi.advanceTimersByTime(SCROLLING_SCROLLBAR_HIDE_MS)
    expect(getScrollbarPhaseForTest(scroller)).toBe('fading')

    vi.spyOn(document, 'elementFromPoint').mockReturnValue(scroller)
    document.dispatchEvent(
      new PointerEvent('pointermove', { clientX: 290, clientY: 50, bubbles: true })
    )
    expect(getScrollbarPhaseForTest(scroller)).toBe('fading')
    expect(scroller.classList.contains(SCROLLING_SCROLLBAR_FADING_CLASS)).toBe(true)

    vi.advanceTimersByTime(SCROLLING_SCROLLBAR_FADE_MS + 50)
    expect(getScrollbarPhaseForTest(scroller)).toBe('idle')
  })

  it('淡出中新 scroll 回到 scrolling（持续显形，非闪一下）', () => {
    scroller.dispatchEvent(new Event('scroll', { bubbles: true }))
    vi.advanceTimersByTime(SCROLLING_SCROLLBAR_HIDE_MS)
    expect(getScrollbarPhaseForTest(scroller)).toBe('fading')

    scroller.dispatchEvent(new Event('scroll', { bubbles: true }))
    expect(getScrollbarPhaseForTest(scroller)).toBe('dwelling')
    expect(scroller.classList.contains(SCROLLING_SCROLLBAR_FADING_CLASS)).toBe(false)
    expect(scroller.classList.contains(SCROLLING_SCROLLBAR_CLASS)).toBe(true)
  })

  it('isScrollbarProximity：仅右缘带内为真', () => {
    expect(isScrollbarProximity(scroller, 290, 50)).toBe(true)
    expect(isScrollbarProximity(scroller, 300 - SCROLLING_SCROLLBAR_PROXIMITY_PX, 50)).toBe(true)
    expect(isScrollbarProximity(scroller, 300 - SCROLLING_SCROLLBAR_PROXIMITY_PX - 1, 50)).toBe(
      false
    )
    expect(isScrollbarProximity(scroller, 290, -1)).toBe(false)
  })

  it('指针进入右缘邻近区仅 idle 唤醒；离开后停留再淡出', () => {
    vi.spyOn(document, 'elementFromPoint').mockReturnValue(scroller)
    document.dispatchEvent(
      new PointerEvent('pointermove', { clientX: 290, clientY: 50, bubbles: true })
    )
    expect(scroller.classList.contains(SCROLLING_SCROLLBAR_CLASS)).toBe(true)
    expect(getScrollbarPhaseForTest(scroller)).toBe('scrolling')

    vi.advanceTimersByTime(SCROLLING_SCROLLBAR_HIDE_MS + 50)
    expect(scroller.classList.contains(SCROLLING_SCROLLBAR_CLASS)).toBe(true)

    vi.spyOn(document, 'elementFromPoint').mockReturnValue(document.body)
    document.dispatchEvent(
      new PointerEvent('pointermove', { clientX: 10, clientY: 50, bubbles: true })
    )
    expect(getScrollbarPhaseForTest(scroller)).toBe('dwelling')
    vi.advanceTimersByTime(SCROLLING_SCROLLBAR_HIDE_MS)
    expect(getScrollbarPhaseForTest(scroller)).toBe('fading')
    vi.advanceTimersByTime(SCROLLING_SCROLLBAR_FADE_MS + 50)
    expect(getScrollbarPhaseForTest(scroller)).toBe('idle')
  })

  it('邻近区 pointerdown 拖拽中保持；pointerup 后停留淡出', () => {
    vi.spyOn(document, 'elementFromPoint').mockReturnValue(scroller)
    document.dispatchEvent(
      new PointerEvent('pointerdown', { clientX: 290, clientY: 50, button: 0, bubbles: true })
    )
    expect(scroller.classList.contains(SCROLLING_SCROLLBAR_CLASS)).toBe(true)
    vi.spyOn(document, 'elementFromPoint').mockReturnValue(document.body)
    document.dispatchEvent(
      new PointerEvent('pointermove', { clientX: 10, clientY: 50, bubbles: true })
    )
    vi.advanceTimersByTime(SCROLLING_SCROLLBAR_HIDE_MS + 50)
    expect(scroller.classList.contains(SCROLLING_SCROLLBAR_CLASS)).toBe(true)
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
    vi.advanceTimersByTime(SCROLLING_SCROLLBAR_HIDE_MS + SCROLLING_SCROLLBAR_FADE_MS + 50)
    expect(scroller.classList.contains(SCROLLING_SCROLLBAR_CLASS)).toBe(false)
  })
})
