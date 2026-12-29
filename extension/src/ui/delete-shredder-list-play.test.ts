/**
 * 列表碎纸：锁槽 + fixed portal 叠层可见；done 前槽位保留、portal 仍在。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { playListRowShred } from '@/ui/delete-shredder-list-play'
import {
  LIST_CUTLINES_MS,
  LIST_PILE_DWELL_MS,
  LIST_STRIP_DROOP_MS,
  LIST_STRIP_STAGGER_STEP_MS,
  LIST_STRIP_TIER_COUNT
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

describe('playListRowShred 槽位占位 + portal', () => {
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

  it('同步锁槽高；portal 挂 body 且切线/纸条层可见；done 前槽位与 portal 仍在', async () => {
    const { slotEl, cardEl } = mountRow()
    const runtime = playListRowShred({
      slotEl,
      cardEl,
      spec: {
        title: 'Title',
        excerpt: 'Excerpt body',
        kindLabel: 'Highlight',
        domain: 'example.com',
        savedAt: 'today',
        isBookmark: false
      },
      rowSeed: 1,
      startDelayMs: 80
    })

    expect(parseFloat(slotEl.style.height)).toBe(104)
    expect(parseFloat(slotEl.style.minHeight)).toBe(104)
    expect(slotEl.classList.contains('dsr-vault-slot--shredding')).toBe(true)
    // 切线阶段原卡仍可见；垂落后才藏
    expect(cardEl.style.visibility).not.toBe('hidden')

    const portal = document.body.querySelector<HTMLElement>('.dsr-vault-portal')
    expect(portal).toBeTruthy()
    expect(portal?.parentElement).toBe(document.body)
    expect(portal?.style.position).toBe('fixed')
    expect(parseFloat(portal?.style.width ?? '0')).toBe(360)
    expect(parseFloat(portal?.style.height ?? '0')).toBe(96)

    const cutlines = portal?.querySelector('.dsr-row-cutlines')
    const strips = portal?.querySelector('.dsr-row-strips')
    expect(cutlines).toBeTruthy()
    expect(strips).toBeTruthy()
    expect((cutlines?.innerHTML.length ?? 0) > 0).toBe(true)
    expect(cutlines && getComputedStyle(cutlines).position).toBeTruthy()
    expect(document.body.contains(slotEl)).toBe(true)

    // 叠层不在行内（避免虚拟列表裁切）
    expect(slotEl.querySelector('.dsr-row-cutlines')).toBeNull()
    expect(slotEl.querySelector('.dsr-vault-portal')).toBeNull()

    const ritualMs =
      80 +
      LIST_CUTLINES_MS +
      (LIST_STRIP_TIER_COUNT - 1) * LIST_STRIP_STAGGER_STEP_MS +
      LIST_STRIP_DROOP_MS +
      LIST_PILE_DWELL_MS
    await vi.advanceTimersByTimeAsync(ritualMs - 1)
    expect(document.body.contains(slotEl)).toBe(true)
    expect(document.body.querySelector('.dsr-vault-portal')).toBeTruthy()
    expect(slotEl.classList.contains('dsr-vault-slot--shredding')).toBe(true)

    await vi.advanceTimersByTimeAsync(2)
    await runtime.done
    expect(document.body.querySelector('.dsr-vault-portal')).toBeNull()
  })
})
