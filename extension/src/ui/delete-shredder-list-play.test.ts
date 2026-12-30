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

  it('真实划重点暖纸卡：克隆原卡切片并继承当前计算暖纸底、批注底与赭黄轨色', async () => {
    const { slotEl, cardEl } = mountRow()
    cardEl.className =
      'app-vault-item-card app-vault-item-card--excerpt app-vault-item-card--highlight-quote'
    cardEl.id = 'vault-card-orig'
    cardEl.innerHTML = `
      <div class="app-vault-item-card__body" style="background-color: rgb(251, 249, 243); border: 1px solid rgb(227, 218, 198); border-radius: 12px; color: rgb(34, 44, 36);">
        <div class="type-card-highlight-quote">
          <div class="type-card-highlight-quote__quote">
            <p class="type-card-highlight-quote__body">暖纸摘录正文应原样被切条。</p>
          </div>
          <div class="type-card-highlight-quote__note" style="background-color: rgb(243, 237, 224); color: rgb(58, 51, 38);">
            个人批注不丢色
          </div>
          <div class="type-card-highlight-quote__footer" style="color: rgb(108, 103, 91);">yiveno.com</div>
        </div>
      </div>
    `
    const quoteEl = cardEl.querySelector<HTMLElement>('.type-card-highlight-quote__quote')!
    const origGetComputedStyle = window.getComputedStyle.bind(window)
    const getComputedStyleSpy = vi
      .spyOn(window, 'getComputedStyle')
      .mockImplementation((el: Element, pseudo?: string | null) => {
        if (el === quoteEl && pseudo === '::before') {
          return {
            backgroundColor: 'rgb(201, 151, 59)',
            getPropertyValue: () => ''
          } as unknown as CSSStyleDeclaration
        }
        return origGetComputedStyle(el, pseudo ?? undefined)
      })

    try {
      const runtime = playListRowShred({
        slotEl,
        cardEl,
        spec: {
          title: '忽略的兜底标题',
          excerpt: '忽略的兜底正文',
          kindLabel: '划重点',
          domain: 'yiveno.com',
          savedAt: '今天',
          isBookmark: false
        },
        rowSeed: 2,
        startDelayMs: 0
      })

      await vi.advanceTimersByTimeAsync(LIST_CUTLINES_MS + 20)
      const portal = document.body.querySelector<HTMLElement>('.dsr-vault-portal')
      const stripEls = Array.from(portal?.querySelectorAll<HTMLElement>('.dsr-fold-strip') ?? [])
      expect(stripEls.length).toBeGreaterThanOrEqual(40)

      const firstStrip = stripEls[0]!
      expect(firstStrip.classList.contains('dsr-fold-strip--highlight')).toBe(true)
      expect(firstStrip.style.backgroundColor).toBe('rgb(251, 249, 243)')
      expect(firstStrip.style.borderRightColor).toBe('rgb(227, 218, 198)')
      // 真实克隆切片而非降级伪模板
      expect(firstStrip.querySelector('.dsr-fold-strip__print')).toBeNull()
      const cloneRoot = firstStrip.querySelector<HTMLElement>('.dsr-fold-strip__clone')
      expect(cloneRoot).toBeTruthy()
      expect(cloneRoot?.getAttribute('id')).toBeNull()
      expect(cloneRoot?.style.visibility).toBe('visible')
      expect(cloneRoot?.textContent).toContain('暖纸摘录正文应原样被切条。')
      expect(cloneRoot?.textContent).toContain('个人批注不丢色')

      const clonedBody = cloneRoot?.querySelector<HTMLElement>('.app-vault-item-card__body')
      expect(clonedBody?.style.backgroundColor).toBe('rgb(251, 249, 243)')
      const clonedNote = cloneRoot?.querySelector<HTMLElement>('.type-card-highlight-quote__note')
      expect(clonedNote?.style.backgroundColor).toBe('rgb(243, 237, 224)')
      const clonedQuote = cloneRoot?.querySelector<HTMLElement>('.type-card-highlight-quote__quote')
      expect(clonedQuote?.style.getPropertyValue('--dsr-cloned-rail-bg')).toBe('rgb(201, 151, 59)')

      runtime.cancel()
      await runtime.done
    } finally {
      getComputedStyleSpy.mockRestore()
    }
  })

  it('选中态青玉书签卡：碎纸条保留选中青玉底与边色，不切回牛皮纸或主题色', async () => {
    const { slotEl, cardEl } = mountRow()
    cardEl.className =
      'app-vault-item-card app-vault-item-card--bookmark app-vault-item-card--bookmark-doc app-vault-item-card--selected'
    cardEl.innerHTML = `
      <div class="app-vault-item-card__body" style="background-color: rgb(224, 240, 235); border: 1px solid rgb(36, 102, 93); border-radius: 12px;">
        <div class="type-card-bookmark-doc">
          <p class="type-card-bookmark-doc__title">青玉书签原样碎纸</p>
        </div>
      </div>
    `

    const runtime = playListRowShred({
      slotEl,
      cardEl,
      spec: {
        title: '青玉书签原样碎纸',
        excerpt: '',
        kindLabel: '书签',
        domain: 'developer.chrome.com',
        savedAt: '昨天',
        isBookmark: true
      },
      rowSeed: 3,
      startDelayMs: 0
    })

    await vi.advanceTimersByTimeAsync(LIST_CUTLINES_MS + 20)
    const portal = document.body.querySelector<HTMLElement>('.dsr-vault-portal')
    const strip = portal?.querySelector<HTMLElement>('.dsr-fold-strip')
    expect(strip).toBeTruthy()
    expect(strip?.classList.contains('dsr-fold-strip--bookmark')).toBe(true)
    expect(strip?.style.backgroundColor).toBe('rgb(224, 240, 235)')
    expect(strip?.style.borderRightColor).toBe('rgb(36, 102, 93)')
    expect(strip?.querySelector('.dsr-fold-strip__clone')?.textContent).toContain(
      '青玉书签原样碎纸'
    )

    runtime.cancel()
    await runtime.done
  })
})
