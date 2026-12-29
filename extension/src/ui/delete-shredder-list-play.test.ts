/**
 * 列表碎纸：API 成功后同步锁槽 + 挂叠层；done 前槽位仍在；叠层可见。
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
      top: 0,
      left: 0,
      bottom: 104,
      right: 360,
      x: 0,
      y: 0,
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
      top: 0,
      left: 0,
      bottom: 96,
      right: 360,
      x: 0,
      y: 0,
      toJSON: () => ({})
    })
  })
  slotEl.appendChild(cardEl)
  document.body.appendChild(slotEl)
  return { slotEl, cardEl }
}

describe('playListRowShred 槽位占位', () => {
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

  it('开播前同步锁高度并挂上可见切线/纸条宿主；done 前槽位仍在 DOM', async () => {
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
    const cutlines = slotEl.querySelector('.dsr-row-cutlines')
    const strips = slotEl.querySelector('.dsr-row-strips')
    expect(cutlines).toBeTruthy()
    expect(strips).toBeTruthy()
    expect(cutlines?.innerHTML.length).toBeGreaterThan(0)
    expect(document.body.contains(slotEl)).toBe(true)

    const ritualMs =
      80 +
      LIST_CUTLINES_MS +
      (LIST_STRIP_TIER_COUNT - 1) * LIST_STRIP_STAGGER_STEP_MS +
      LIST_STRIP_DROOP_MS +
      LIST_PILE_DWELL_MS
    await vi.advanceTimersByTimeAsync(ritualMs - 1)
    expect(document.body.contains(slotEl)).toBe(true)
    expect(slotEl.classList.contains('dsr-vault-slot--shredding')).toBe(true)

    await vi.advanceTimersByTimeAsync(2)
    await runtime.done
    expect(slotEl.querySelector('.dsr-row-cutlines')).toBeNull()
    expect(slotEl.querySelector('.dsr-row-strips')).toBeNull()
  })
})
