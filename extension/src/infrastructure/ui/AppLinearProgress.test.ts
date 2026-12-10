/**
 * AppLinearProgress：不确定态 reduced-motion 降级 + 电池色谱契约。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('AppLinearProgress 样式契约（G1）', () => {
  it('不确定动画含 prefers-reduced-motion: reduce 静态半宽条降级', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppLinearProgress.vue'), 'utf8')
    expect(source).toContain('prefers-reduced-motion: reduce')
    expect(source).toContain('app-linear-progress__bar--indeterminate')
    expect(source).toMatch(
      /prefers-reduced-motion:\s*reduce[\s\S]*app-linear-progress__bar--indeterminate[\s\S]*width:\s*50%/
    )
    expect(source).toMatch(
      /prefers-reduced-motion:\s*reduce[\s\S]*app-linear-progress__bar--indeterminate[\s\S]*animation:\s*none/
    )
  })

  it('spectrum=battery：按剩余比例 color-mix accent→danger', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AppLinearProgress.vue'), 'utf8')
    expect(source).toContain("spectrum?: 'discrete' | 'battery'")
    expect(source).toContain('color-mix(in srgb, var(--danger)')
    expect(source).toContain('data-spectrum')
  })
})
