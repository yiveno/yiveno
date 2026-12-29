/**
 * 详情碎纸机仪式组件定向测（定版：真实内容零偏移零缩放直接喂入）：
 * - 批注先喂、标题最后分段顺序；
 * - 碎纸全程真实内容零偏移（起点 dy=0）零缩放（无 scale），不替换假卡片；
 * - 碎纸机从底部弹出停稳后，真实内容匀速向下移动并精确 clip-path 裁切，全宽 4 相位切出 7–9px 细丝；
 * - API 失败停喂、真实内容滚回原位恢复并 emit('restored')；
 * - 动画关 / RM 直达终态（零过程动画）；跳过立即可用。
 */
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const interfaceAnimationEnabled = vi.fn(() => true)

vi.mock('@/ui/interface-animation', () => ({
  interfaceAnimationEnabled: () => interfaceAnimationEnabled()
}))

import DetailShredderRitual from '@/ui/DetailShredderRitual.vue'
import { buildDetailSheetTextBands } from '@/ui/delete-shredder-detail-play'

function createInstantAnim(delayMs = 10): Animation {
  const anim = {
    cancel: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    finish: vi.fn(),
    onfinish: null,
    oncancel: null
  } as unknown as Animation
  window.setTimeout(() => {
    anim.onfinish?.call(anim, new Event('finish') as unknown as AnimationPlaybackEvent)
  }, delayMs)
  return anim
}

function mountRealDetailContent(): {
  reading: HTMLElement
  titleRow: HTMLElement
  meta: HTMLElement
  article: HTMLElement
} {
  const chrome = document.createElement('header')
  chrome.className = 'detail-chrome-header'
  Object.defineProperty(chrome, 'getBoundingClientRect', {
    value: () => ({ top: 0, bottom: 56, left: 0, right: 960, width: 960, height: 56 })
  })

  const reading = document.createElement('div')
  reading.className = 'detail-reading'
  Object.defineProperty(reading, 'getBoundingClientRect', {
    value: () => ({ top: 60, bottom: 560, left: 120, right: 640, width: 520, height: 500 })
  })

  const titleRow = document.createElement('div')
  titleRow.className = 'detail-header-title-row'
  Object.defineProperty(titleRow, 'getBoundingClientRect', {
    value: () => ({ top: 68, bottom: 108, left: 120, right: 640, width: 520, height: 40 })
  })

  const meta = document.createElement('p')
  meta.className = 'detail-header-meta'
  Object.defineProperty(meta, 'getBoundingClientRect', {
    value: () => ({ top: 112, bottom: 134, left: 120, right: 640, width: 520, height: 22 })
  })

  const article = document.createElement('article')
  article.className = 'detail-article'
  Object.defineProperty(article, 'getBoundingClientRect', {
    value: () => ({ top: 148, bottom: 540, left: 120, right: 640, width: 520, height: 392 })
  })

  reading.append(titleRow, meta, article)
  document.body.append(chrome, reading)
  return { reading, titleRow, meta, article }
}

const SAMPLE_SHEET = {
  title: '详情页最终压轴标题',
  sourceLabel: '2 小时前 · 划重点 · yiveno.com',
  bodyTexts: ['第一段真实正文内容，测试自然分段。', '第二段真实正文内容，验证批注先喂。'],
  notes: [
    { time: '12月26日', text: '第一条真实批注内容' },
    { time: '12月28日', text: '第二条真实批注内容' }
  ]
}

describe('DetailShredderRitual', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    interfaceAnimationEnabled.mockReturnValue(true)
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 680 })
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 960 })
    Element.prototype.animate = vi.fn(function animate(
      this: Element,
      _kf: Keyframe[] | PropertyIndexedKeyframes | null,
      opts?: number | KeyframeAnimationOptions
    ) {
      const dur = typeof opts === 'number' ? opts : (opts?.duration ?? 10)
      const delay = this.classList.contains('dsr-shred-strip')
        ? Math.max(80, Number(dur) || 80)
        : 10
      return createInstantAnim(delay)
    })
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb =>
      window.setTimeout(() => cb(performance.now()), 16)
    )
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(id => window.clearTimeout(id))
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    document.body.innerHTML = ''
    // @ts-expect-error 测后清 polyfill
    delete Element.prototype.animate
  })

  it('分段顺序：批注先喂 → 正文末段到首段 → 来源 → 标题最后', () => {
    const bands = buildDetailSheetTextBands(SAMPLE_SHEET)
    expect(bands[0]?.kind).toBe('note')
    expect(bands[0]?.isKraft).toBe(true)
    expect(bands[0]?.text).toContain('第一条真实批注内容')
    expect(bands[1]?.kind).toBe('body')
    expect(bands[1]?.text).toBe('第二段真实正文内容，验证批注先喂。')
    expect(bands[2]?.kind).toBe('body')
    expect(bands[2]?.text).toBe('第一段真实正文内容，测试自然分段。')
    expect(bands[3]?.kind).toBe('meta')
    expect(bands[bands.length - 1]?.kind).toBe('title')
    expect(bands[bands.length - 1]?.text).toBe('详情页最终压轴标题')
  })

  it('直接驱动真实内容零偏移零缩放喂入；全宽多根细丝可见；结束清零活 DOM 并 emit done', async () => {
    const { titleRow, article } = mountRealDetailContent()
    const wrapper = mount(DetailShredderRitual, {
      props: {
        active: true,
        apiOutcome: 'success',
        sheet: SAMPLE_SHEET,
        skipLabel: '跳过',
        hasNotes: true
      }
    })

    // 1) 机子弹起瞬间：真实内容零偏移、零缩放，不渲染任何假代理卡片
    await vi.advanceTimersByTimeAsync(5)
    expect(wrapper.find('[data-testid="detail-shredder-paper"]').exists()).toBe(false)
    expect(wrapper.find('[data-testid="detail-shredder-back-dock"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="detail-shredder-dock"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="detail-shredder-pile"]').exists()).toBe(true)
    expect(titleRow.style.transform).toBe('')
    expect(article.style.transform).toBe('')

    // 2) 推进到喂纸中段：真实内容仅做纯竖直 translate3d(0px, dy, 0)（零缩放、零横移）+ clip-path 裁切
    await vi.advanceTimersByTimeAsync(220)
    expect(titleRow.style.transform).toMatch(/^translate3d\(0px, \d+(\.\d+)?px, 0\)$/)
    expect(article.style.transform).not.toMatch(/scale|skew|rotate/i)
    expect(article.style.clipPath).toMatch(/^inset\(/)

    const chamber = wrapper.find('[data-testid="detail-shredder-chamber"]').element as HTMLElement
    const midStrips = Array.from(chamber.querySelectorAll<HTMLElement>('.dsr-shred-strip'))
    expect(midStrips.length).toBeGreaterThan(5)
    for (const s of midStrips) {
      const w = parseFloat(s.style.width)
      expect(w).toBeGreaterThanOrEqual(7)
      expect(w).toBeLessThanOrEqual(9)
      expect(s.style.opacity).toBe('1')
    }
    expect(midStrips[0]?.textContent).toContain('批注')

    // 3) 推进至结束：活 DOM 归零并发出 done
    await vi.advanceTimersByTimeAsync(2200)
    expect(wrapper.emitted('done')?.length).toBe(1)
    expect(wrapper.emitted('restored')).toBeUndefined()
    expect(chamber.children.length).toBe(0)
    wrapper.unmount()
  })

  it('API 失败：停喂、真实内容滚回原位恢复内联样式并 emit restored', async () => {
    const { titleRow, article } = mountRealDetailContent()
    const wrapper = mount(DetailShredderRitual, {
      props: {
        active: true,
        apiOutcome: 'failure',
        sheet: SAMPLE_SHEET,
        skipLabel: '跳过',
        hasNotes: true
      }
    })

    await vi.advanceTimersByTimeAsync(2200)
    expect(wrapper.emitted('restored')?.length).toBe(1)
    expect(wrapper.emitted('done')).toBeUndefined()
    // 真实内容已完整复原回原位（零残留位移与裁切）
    expect(titleRow.style.transform).toBe('')
    expect(titleRow.style.clipPath).toBe('')
    expect(article.style.transform).toBe('')
    expect(article.style.clipPath).toBe('')
    wrapper.unmount()
  })

  it('动画关 / RM：直达终态，不触发过程动画', async () => {
    interfaceAnimationEnabled.mockReturnValue(false)
    mountRealDetailContent()
    const wrapper = mount(DetailShredderRitual, {
      props: {
        active: true,
        apiOutcome: 'success',
        sheet: SAMPLE_SHEET,
        skipLabel: '跳过',
        hasNotes: false
      }
    })

    await vi.advanceTimersByTimeAsync(50)
    expect(wrapper.emitted('done')?.length).toBe(1)
    expect(Element.prototype.animate).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it('点击跳过：立刻收尾并触发 skip + done', async () => {
    mountRealDetailContent()
    const wrapper = mount(DetailShredderRitual, {
      props: {
        active: true,
        apiOutcome: 'success',
        sheet: SAMPLE_SHEET,
        skipLabel: '跳过',
        hasNotes: false
      }
    })

    await vi.advanceTimersByTimeAsync(40)
    await wrapper.find('[data-testid="detail-shredder-skip"]').trigger('click')
    expect(wrapper.emitted('skip')?.length).toBe(1)
    expect(wrapper.emitted('done')?.length).toBe(1)
    wrapper.unmount()
  })
})
