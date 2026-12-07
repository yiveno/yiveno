/**
 * 页脚链接目标尺寸 ≥24px（UIUX-16 · WCAG 2.2 AA）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('site-footer 目标尺寸（UIUX-16）', () => {
  it('.site-footer a 有 min-height 24px', () => {
    const css = readFileSync(resolve(import.meta.dirname, 'site-deferred.css'), 'utf8')
    expect(css).toMatch(/\.site-footer a\s*\{[\s\S]*?min-height:\s*24px/)
  })
})
