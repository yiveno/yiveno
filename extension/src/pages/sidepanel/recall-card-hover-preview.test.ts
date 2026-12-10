import { describe, expect, it, vi } from 'vitest'

import {
  bindHoverPreviewEscapeDismiss,
  bindHoverPreviewScrollDismiss,
  createHoverPreviewDelayController,
  createHoverPreviewScrollRearm,
  placeHoverPreviewInPanel,
  resolveRecallHoverPreviewScrollRoot,
  shouldIgnoreHoverPreviewPointerLeave,
  RECALL_CARD_PREVIEW_GAP_PX,
  RECALL_CARD_PREVIEW_HOVER_DELAY_MS,
  RECALL_CARD_PREVIEW_SCROLL_REARM_MS
} from '@/pages/sidepanel/recall-card-hover-preview'

describe('placeHoverPreviewInPanel', () => {
  const panel = { top: 0, left: 0, right: 360, bottom: 800, width: 360, height: 800 }

  it('与锚定卡等宽；下方空间够 → below，高度至少盖住邻项', () => {
    const anchor = new DOMRect(12, 120, 336, 88)
    const placed = placeHoverPreviewInPanel({
      panel,
      anchor,
      neighborHeight: 88,
      previewHeightEstimate: 88
    })
    expect(placed.side).toBe('below')
    expect(placed.width).toBe(336)
    expect(placed.left).toBe(12)
    expect(placed.top).toBe(120 + 88 + RECALL_CARD_PREVIEW_GAP_PX)
    expect(placed.height).toBeGreaterThanOrEqual(88)
    expect(placed.height).toBeLessThanOrEqual(placed.maxHeight)
  })

  it('末项：下方不够且上方更大 → above，盖住上方邻项', () => {
    const anchor = new DOMRect(12, 720, 336, 72)
    const placed = placeHoverPreviewInPanel({
      panel,
      anchor,
      neighborHeight: 72,
      previewHeightEstimate: 72
    })
    expect(placed.side).toBe('above')
    expect(placed.width).toBe(336)
    expect(placed.top + placed.height).toBe(720 - RECALL_CARD_PREVIEW_GAP_PX)
    expect(placed.height).toBeGreaterThanOrEqual(72)
  })

  it('贴边时 left/width 夹进 panel，不溢出', () => {
    const narrow = { top: 0, left: 0, right: 200, bottom: 600, width: 200, height: 600 }
    const placed = placeHoverPreviewInPanel({
      panel: narrow,
      anchor: new DOMRect(-10, 80, 220, 64),
      neighborHeight: 64
    })
    expect(placed.left).toBeGreaterThanOrEqual(8)
    expect(placed.left + placed.width).toBeLessThanOrEqual(200 - 8 + 0.5)
    expect(placed.width).toBeLessThanOrEqual(200 - 16)
  })
})

describe('createHoverPreviewDelayController', () => {
  it('延迟后才 onShow；leave 取消待显示', () => {
    vi.useFakeTimers()
    const scheduled: Array<{ fn: () => void; ms: number }> = []
    const controller = createHoverPreviewDelayController({
      delayMs: RECALL_CARD_PREVIEW_HOVER_DELAY_MS,
      schedule: (fn, ms) => {
        scheduled.push({ fn, ms })
        return setTimeout(fn, ms)
      },
      cancel: id => clearTimeout(id)
    })

    const onShow = vi.fn()
    controller.enter('card-1', onShow)
    expect(onShow).not.toHaveBeenCalled()
    expect(scheduled[0]?.ms).toBe(RECALL_CARD_PREVIEW_HOVER_DELAY_MS)

    controller.leave('card-1')
    vi.advanceTimersByTime(RECALL_CARD_PREVIEW_HOVER_DELAY_MS + 10)
    expect(onShow).not.toHaveBeenCalled()

    controller.enter('card-1', onShow)
    vi.advanceTimersByTime(RECALL_CARD_PREVIEW_HOVER_DELAY_MS)
    expect(onShow).toHaveBeenCalledTimes(1)

    vi.useRealTimers()
  })

  it('换卡：取消旧计时，只服务最新卡', () => {
    vi.useFakeTimers()
    const controller = createHoverPreviewDelayController({
      delayMs: RECALL_CARD_PREVIEW_HOVER_DELAY_MS
    })
    const onA = vi.fn()
    const onB = vi.fn()
    controller.enter('a', onA)
    controller.enter('b', onB)
    vi.advanceTimersByTime(RECALL_CARD_PREVIEW_HOVER_DELAY_MS)
    expect(onA).not.toHaveBeenCalled()
    expect(onB).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it('cancelAll 清待显示', () => {
    vi.useFakeTimers()
    const controller = createHoverPreviewDelayController({
      delayMs: RECALL_CARD_PREVIEW_HOVER_DELAY_MS
    })
    const onShow = vi.fn()
    controller.enter('card-1', onShow)
    controller.cancelAll()
    vi.advanceTimersByTime(RECALL_CARD_PREVIEW_HOVER_DELAY_MS + 50)
    expect(onShow).not.toHaveBeenCalled()
    vi.useRealTimers()
  })

  it('默认延迟常量为 600ms（设计标准 §6.2.6）', () => {
    expect(RECALL_CARD_PREVIEW_HOVER_DELAY_MS).toBe(600)
  })
})

describe('resolveRecallHoverPreviewScrollRoot / bindHoverPreviewScrollDismiss', () => {
  it('从卡组向上找到 .recall-body；scroll 触发 onDismiss', () => {
    const root = document.createElement('div')
    root.className = 'recall-body'
    const card = document.createElement('div')
    root.appendChild(card)
    expect(resolveRecallHoverPreviewScrollRoot(card)).toBe(root)
    expect(resolveRecallHoverPreviewScrollRoot(null)).toBeNull()

    const onDismiss = vi.fn()
    const stop = bindHoverPreviewScrollDismiss(root, onDismiss)
    root.dispatchEvent(new Event('scroll'))
    expect(onDismiss).toHaveBeenCalledTimes(1)
    stop()
    root.dispatchEvent(new Event('scroll'))
    expect(onDismiss).toHaveBeenCalledTimes(1)
  })

  it('scrollRoot=null 时 bind 返回空解绑，不抛', () => {
    expect(() => bindHoverPreviewScrollDismiss(null, () => {})()).not.toThrow()
  })
})

describe('shouldIgnoreHoverPreviewPointerLeave', () => {
  it('hit 仍在 group 内 → 忽略 leave', () => {
    const group = document.createElement('div')
    const child = document.createElement('span')
    group.appendChild(child)
    expect(
      shouldIgnoreHoverPreviewPointerLeave({
        group,
        clientX: 0,
        clientY: 0,
        elementFromPoint: () => child
      })
    ).toBe(true)
  })

  it('hit 在 group 外 / 无 group → 不忽略', () => {
    const group = document.createElement('div')
    expect(
      shouldIgnoreHoverPreviewPointerLeave({
        group,
        clientX: 0,
        clientY: 0,
        elementFromPoint: () => document.createElement('div')
      })
    ).toBe(false)
    expect(
      shouldIgnoreHoverPreviewPointerLeave({
        group: null,
        clientX: 0,
        clientY: 0,
        elementFromPoint: () => document.createElement('div')
      })
    ).toBe(false)
  })
})

describe('bindHoverPreviewEscapeDismiss', () => {
  it('Escape 且 shouldDismiss → onDismiss；可还原焦点', () => {
    const onDismiss = vi.fn()
    const focusTarget = document.createElement('button')
    const focusSpy = vi.spyOn(focusTarget, 'focus')
    const stop = bindHoverPreviewEscapeDismiss({
      shouldDismiss: () => true,
      onDismiss,
      restoreFocusTo: focusTarget,
      target: document
    })
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(onDismiss).toHaveBeenCalledTimes(1)
    expect(focusSpy).toHaveBeenCalled()
    stop()
  })

  it('shouldDismiss=false → 不收起', () => {
    const onDismiss = vi.fn()
    const stop = bindHoverPreviewEscapeDismiss({
      shouldDismiss: () => false,
      onDismiss,
      target: document
    })
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(onDismiss).not.toHaveBeenCalled()
    stop()
  })

  it('非 Escape → 忽略', () => {
    const onDismiss = vi.fn()
    const stop = bindHoverPreviewEscapeDismiss({
      shouldDismiss: () => true,
      onDismiss,
      target: document
    })
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    expect(onDismiss).not.toHaveBeenCalled()
    stop()
  })
})

describe('createHoverPreviewScrollRearm', () => {
  it('settle 后 shouldRearm 为真才 onRearm；cancel 中止', () => {
    vi.useFakeTimers()
    const rearm = createHoverPreviewScrollRearm({
      settleMs: RECALL_CARD_PREVIEW_SCROLL_REARM_MS
    })
    const onRearm = vi.fn()
    rearm.noteScroll(() => true, onRearm)
    vi.advanceTimersByTime(RECALL_CARD_PREVIEW_SCROLL_REARM_MS - 10)
    expect(onRearm).not.toHaveBeenCalled()
    vi.advanceTimersByTime(20)
    expect(onRearm).toHaveBeenCalledTimes(1)

    rearm.noteScroll(() => true, onRearm)
    rearm.cancel()
    vi.advanceTimersByTime(RECALL_CARD_PREVIEW_SCROLL_REARM_MS + 50)
    expect(onRearm).toHaveBeenCalledTimes(1)
    vi.useRealTimers()
  })

  it('shouldRearm 为假 → 不 onRearm', () => {
    vi.useFakeTimers()
    const rearm = createHoverPreviewScrollRearm({ settleMs: 160 })
    const onRearm = vi.fn()
    rearm.noteScroll(() => false, onRearm)
    vi.advanceTimersByTime(200)
    expect(onRearm).not.toHaveBeenCalled()
    vi.useRealTimers()
  })
})
