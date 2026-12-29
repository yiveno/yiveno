/**
 * 详情碎纸机仪式组件定向测：
 * - 批注先喂、标题最后分段顺序；
 * - 中帧三明治结构（后唇 + 纸页裁切罩 + 机头前脸 + 透明仓 + 细丝簇堆层）挂载可见；
 * - 全宽 4 相位生成多根 7–9px 真实文本细丝（非单根牙签）且 opacity 恒 1；
 * - API 失败停喂回升并 emit('restored')；
 * - 动画关直达终态（零过程动画）；跳过立即可用。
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
    // 让纸条动画（200ms+）在喂纸中帧仍可见，机子弹起/咬合则快进完成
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

  it('动画开 + API 成功：中帧三明治与全宽细丝挂载可见，结束清零活 DOM 并 emit done', async () => {
    const wrapper = mount(DetailShredderRitual, {
      props: {
        active: true,
        apiOutcome: 'success',
        sheet: SAMPLE_SHEET,
        skipLabel: '跳过',
        hasNotes: true
      }
    })

    await vi.advanceTimersByTimeAsync(120)

    expect(wrapper.find('[data-testid="detail-shredder-ritual"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="detail-shredder-back-dock"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="detail-shredder-paper"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="detail-shredder-dock"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="detail-shredder-pile"]').exists()).toBe(true)

    // 推进到喂纸中段：验证每波全宽多根细丝（>1 根，非单根牙签）且宽 7–9px、opacity 恒 1
    const chamber = wrapper.find('[data-testid="detail-shredder-chamber"]').element as HTMLElement
    const midStrips = Array.from(chamber.querySelectorAll<HTMLElement>('.dsr-shred-strip'))
    expect(midStrips.length).toBeGreaterThan(5)
    for (const s of midStrips) {
      const w = parseFloat(s.style.width)
      expect(w).toBeGreaterThanOrEqual(7)
      expect(w).toBeLessThanOrEqual(9)
      expect(s.style.opacity).toBe('1')
    }
    // 真实文本切片（批注先喂）
    expect(midStrips[0]?.textContent).toContain('批注')

    // 推进完整流程结束
    await vi.advanceTimersByTimeAsync(2200)

    expect(wrapper.emitted('done')?.length).toBe(1)
    expect(wrapper.emitted('restored')).toBeUndefined()
    // 结束后仓内不残留活 DOM
    expect(chamber.children.length).toBe(0)
    wrapper.unmount()
  })

  it('API 失败：停喂回升复原并 emit restored，绝不假碎 done', async () => {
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
    wrapper.unmount()
  })

  it('动画关 / RM：直达终态，不触发过程动画', async () => {
    interfaceAnimationEnabled.mockReturnValue(false)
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
