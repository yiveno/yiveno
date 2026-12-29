/**
 * 列表碎纸：锁槽 + fixed portal 叠层可见 + 凹槽底板对比 + 纸条 7–9px / opacity=1 / center top；
 * done 前槽位保留、portal 仍在；done 后 portal 清理零残留。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { playListRowShred } from '@/ui/delete-shredder-list-play'
import {
  LIST_CUTLINES_MS,
  LIST_PILE_DWELL_MS,
  LIST_STRIP_DROOP_MS,
  LIST_STRIP_STAGGER_STEP_MS,
  LIST_STRIP_TIER_COUNT,
  STRIP_WIDTH_MAX_PX,
  STRIP_WIDTH_MIN_PX
} from '@/ui/delete-shredder-ritual-physics'

function mountRow(): { slotEl: HTMLElement; cardEl: HTMLElement } {
  const slotEl = document.createElement('div')
  slotEl.className = 'excerpt-vault-item'
  slotEl.setAttribute('data-memory-item-id', 'row-1')
  slotEl.style.width = '360px'
  slotEl.style.height = '104px'
  Object.defineProperty(slotEl, 'getBoundingClientRect', {
    value: () => ({
      width: 360,
      height: 104,
      top: 40,
      left: 12,
      bottom: 144,
      right: 372,
      x: 12,
      y: 40,
      toJSON: () => ({})
    })
  })
  const cardEl = document.createElement('div')
  cardEl.className = 'app-vault-item-card'
  cardEl.style.width = '360px'
  cardEl.style.height = '96px'
  Object.defineProperty(cardEl, 'getBoundingClientRect', {
    value: () => ({
      width: 360,
      height: 96,
      top: 40,
      left: 12,
      bottom: 136,
      right: 372,
      x: 12,
      y: 40,
      toJSON: () => ({})
    })
  })
  slotEl.appendChild(cardEl)
  document.body.appendChild(slotEl)
  return { slotEl, cardEl }
}

describe('playListRowShred 槽位占位 + portal 中帧可见性', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    Element.prototype.animate = vi.fn(function animate(this: Element) {
      return {
        cancel: vi.fn(),
        finished: Promise.resolve(),
        play: vi.fn(),
        pause: vi.fn(),
        finish: vi.fn(),
        reverse: vi.fn(),
        updatePlaybackRate: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
        currentTime: 0,
        effect: null,
        id: '',
        pending: false,
        playState: 'running',
        playbackRate: 1,
        replaceState: 'active',
        startTime: 0,
        timeline: null,
        oncancel: null,
        onfinish: null,
        onremove: null,
        ready: Promise.resolve(),
        commitStyles: vi.fn(),
        persist: vi.fn()
      } as unknown as Animation
    })
  })

  afterEach(() => {
    vi.useRealTimers()
    document.body.innerHTML = ''
    // @ts-expect-error 测后清 polyfill
    delete Element.prototype.animate
  })

  it('同步锁槽高；切线→垂落中帧 portal 与纸条可见且参数达标；done 后清理', async () => {
    const { slotEl, cardEl } = mountRow()
    const runtime = playListRowShred({
      slotEl,
      cardEl,
      spec: {
        title: '真实重点标题',
        excerpt: '这是一段来自本地知识库的真实摘录正文。',
        kindLabel: '划重点',
        domain: 'yiveno.com',
        savedAt: '今天',
        isBookmark: false
      },
      rowSeed: 1,
      startDelayMs: 80
    })

    // 1) 同步锁槽高 + 解除 content-visibility
    expect(slotEl.style.contentVisibility).toBe('visible')
    expect(parseFloat(slotEl.style.height)).toBe(104)
    expect(parseFloat(slotEl.style.minHeight)).toBe(104)
    expect(slotEl.classList.contains('dsr-vault-slot--shredding')).toBe(true)
    expect(cardEl.style.visibility).not.toBe('hidden')

    const portal = document.body.querySelector<HTMLElement>('.dsr-vault-portal')
    expect(portal).toBeTruthy()
    expect(portal?.parentElement).toBe(document.body)
    expect(portal?.style.position).toBe('fixed')
    expect(Number(portal?.style.zIndex)).toBeGreaterThanOrEqual(100)
    expect(parseFloat(portal?.style.width ?? '0')).toBe(360)
    expect(parseFloat(portal?.style.height ?? '0')).toBe(96)

    const cutlines = portal?.querySelector('.dsr-row-cutlines')
    const strips = portal?.querySelector('.dsr-row-strips')
    expect(cutlines).toBeTruthy()
    expect(strips).toBeTruthy()
    expect((cutlines?.innerHTML.length ?? 0) > 0).toBe(true)
    expect(slotEl.querySelector('.dsr-vault-portal')).toBeNull()

    // 2) 推进到第 2 步垂落中帧（startDelay 80 + cutlines 300 + 20ms）
    await vi.advanceTimersByTimeAsync(80 + LIST_CUTLINES_MS + 20)
    expect(slotEl.classList.contains('dsr-vault-slot--dropping')).toBe(true)
    expect(cardEl.style.visibility).toBe('hidden')
    // 垂落阶段 portal 切至凹槽底，而非白底遮挡
    expect(portal?.classList.contains('dsr-vault-portal--dropping')).toBe(true)
    expect(portal?.style.background).toContain('--dsr-slot-well-bg')

    const stripEls = Array.from(portal?.querySelectorAll<HTMLElement>('.dsr-fold-strip') ?? [])
    expect(stripEls.length).toBeGreaterThanOrEqual(40)
    for (const s of stripEls) {
      const w = parseFloat(s.style.width)
      expect(w).toBeGreaterThanOrEqual(STRIP_WIDTH_MIN_PX)
      expect(w).toBeLessThanOrEqual(STRIP_WIDTH_MAX_PX)
      expect(s.style.opacity).toBe('1')
      expect(s.style.transformOrigin).toBe('center top')
    }
    // 真实文本切片存在且未重复拼接
    expect(stripEls[0]?.textContent).toContain('真实重点标题')
    expect(stripEls[0]?.textContent).toContain('这是一段来自本地知识库的真实摘录正文。')

    // 3) 推进到结束前 1ms：槽位与 portal 仍在
    const ritualMs =
      80 +
      LIST_CUTLINES_MS +
      (LIST_STRIP_TIER_COUNT - 1) * LIST_STRIP_STAGGER_STEP_MS +
      LIST_STRIP_DROOP_MS +
      LIST_PILE_DWELL_MS
    await vi.advanceTimersByTimeAsync(ritualMs - (80 + LIST_CUTLINES_MS + 20) - 1)
    expect(document.body.contains(slotEl)).toBe(true)
    expect(document.body.querySelector('.dsr-vault-portal')).toBeTruthy()

    // 4) 结束后 portal 销毁归零
    await vi.advanceTimersByTimeAsync(2)
    await runtime.done
    expect(document.body.querySelector('.dsr-vault-portal')).toBeNull()
  })
})
