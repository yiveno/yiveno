/**
 * AppLinearProgress：条高 token、确定态过渡/流光、value 必填、禁 indeterminate。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const source = readFileSync(resolve(import.meta.dirname, 'AppLinearProgress.vue'), 'utf8')
const brandCss = readFileSync(
  resolve(import.meta.dirname, '../../../packages/design-tokens/css/brand.css'),
  'utf8'
)

describe('AppLinearProgress 样式契约（G1）', () => {
  it('条高走 --progress-height；brand token 为 16px', () => {
    expect(brandCss).toMatch(/--progress-height:\s*16px/)
    expect(brandCss).toMatch(/--progress-inline-max-width:\s*200px/)
    expect(source).toContain('height: var(--progress-height)')
    expect(source).not.toMatch(/height:\s*4px/)
    expect(source).not.toMatch(/height:\s*6px/)
  })

  it('可选 infoLabel：条内叠层文案；填充段 on-accent 反白 clip', () => {
    expect(source).toContain('infoLabel?: string')
    expect(source).toContain('app-linear-progress__info')
    expect(source).toContain('app-linear-progress--info')
    expect(source).toContain('app-linear-progress__info--invert')
    expect(source).toContain('--app-linear-progress-ratio')
    expect(source).toMatch(
      /\.app-linear-progress__info--invert\s*\{[\s\S]*?color:\s*var\(--on-accent\)/
    )
    expect(source).toContain(
      'clip-path: inset(0 calc((1 - var(--app-linear-progress-ratio)) * 100%) 0 0)'
    )
    expect(source).toContain('v-if="showInfo"')
  })

  it('确定态 scaleX 过渡用中时长 + 标准缓动；instant / RM 直达', () => {
    expect(source).toContain(
      'transition: transform var(--motion-duration-medium) var(--motion-easing-standard)'
    )
    expect(source).toContain('transform-origin: left center')
    expect(source).toContain('scaleX(${clampedRatio})')
    expect(source).not.toMatch(/transition:\s*width\b/)
    expect(source).toContain('instant?: boolean')
    expect(source).toContain('app-linear-progress--instant')
    expect(source).toMatch(
      /\.app-linear-progress--instant\s+\.app-linear-progress__bar\s*\{[\s\S]*?transition:\s*none/
    )
  })

  it('流光：sheen 默认 false；伪元素 transform；满格不流光', () => {
    expect(source).toContain('sheen: false')
    expect(source).toContain('app-linear-progress--sheen')
    expect(source).toContain('app-linear-sheen')
    expect(source).not.toMatch(/@keyframes\s+[a-z0-9_-]*shimmer/i)
    expect(source).toContain('transform: translateX(-100%)')
    expect(source).toContain('return clampedRatio.value < 1')
  })

  it('无 indeterminate；value 必填；reduced-motion 保留确定态过渡/流光降级', () => {
    expect(source).not.toMatch(/indeterminate/i)
    expect(source).toMatch(/value:\s*number/)
    expect(source).not.toMatch(/value\?:\s*number/)
    expect(source).toContain('prefers-reduced-motion: reduce')
    expect(source).toMatch(/prefers-reduced-motion:\s*reduce[\s\S]*transition:\s*none/)
    expect(source).toMatch(
      /prefers-reduced-motion:\s*reduce[\s\S]*app-linear-progress--sheen[\s\S]*content:\s*none/
    )
  })

  it('spectrum=battery：按剩余比例 color-mix accent→danger', () => {
    expect(source).toContain("spectrum?: 'discrete' | 'battery'")
    expect(source).toContain('color-mix(in srgb, var(--danger)')
    expect(source).toContain('data-spectrum')
  })

  it('aria-valuenow 恒输出 round(clampedRatio * 100)', () => {
    expect(source).toContain(':aria-valuenow="Math.round(clampedRatio * 100)"')
    expect(source).toContain('role="progressbar"')
    expect(source).toContain(':aria-valuemin="0"')
    expect(source).toContain(':aria-valuemax="100"')
  })

  it('tone / sheen prop 仍在', () => {
    expect(source).toContain("tone?: 'accent' | 'warning' | 'danger'")
    expect(source).toContain('sheen?: boolean')
    expect(source).toContain('app-linear-progress--warning')
    expect(source).toContain('app-linear-progress--danger')
  })
})
