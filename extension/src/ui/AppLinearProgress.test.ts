/**
 * AppLinearProgress：条高 token、确定态过渡/流光、不确定态 reduced-motion。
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
  it('条高走 --progress-height；brand token 为 6px', () => {
    expect(brandCss).toMatch(/--progress-height:\s*6px/)
    expect(brandCss).toMatch(/--progress-inline-max-width:\s*200px/)
    expect(source).toContain('height: var(--progress-height)')
    expect(source).not.toMatch(/height:\s*4px/)
  })

  it('确定态 width 过渡用中时长 + 标准缓动', () => {
    expect(source).toContain(
      'transition: width var(--motion-duration-medium) var(--motion-easing-standard)'
    )
  })

  it('流光：sheen 默认 false；伪元素 transform；满格/不定态不流光', () => {
    expect(source).toContain('sheen: false')
    expect(source).toContain('app-linear-progress--sheen')
    expect(source).toContain('app-linear-sheen')
    expect(source).not.toMatch(/@keyframes\s+[a-z0-9_-]*shimmer/i)
    expect(source).toContain('transform: translateX(-100%)')
    expect(source).toContain('return clampedRatio.value < 1')
  })

  it('不确定动画含 prefers-reduced-motion: reduce 静态半宽条降级', () => {
    expect(source).toContain('prefers-reduced-motion: reduce')
    expect(source).toContain('app-linear-progress__bar--indeterminate')
    expect(source).toMatch(
      /prefers-reduced-motion:\s*reduce[\s\S]*app-linear-progress__bar--indeterminate[\s\S]*width:\s*50%/
    )
    expect(source).toMatch(
      /prefers-reduced-motion:\s*reduce[\s\S]*app-linear-progress__bar--indeterminate[\s\S]*animation:\s*none/
    )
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
})
