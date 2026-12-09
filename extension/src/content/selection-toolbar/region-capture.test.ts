import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import {
  isRegionRectTooSmall,
  normalizeDragRect,
  REGION_CAPTURE_TOKEN_STYLE
} from '@/content/selection-toolbar/region-capture'

describe('region-capture 取消与几何', () => {
  it('token 样式含浅色默认与 data-color-scheme=dark 覆盖', () => {
    expect(REGION_CAPTURE_TOKEN_STYLE).toMatch(/data-color-scheme\s*=\s*['"]dark['"]/)
    expect(REGION_CAPTURE_TOKEN_STYLE).toContain('--overlay-scrim')
    expect(REGION_CAPTURE_TOKEN_STYLE).toContain('--surface-inverse')
    expect(REGION_CAPTURE_TOKEN_STYLE).toContain('--on-surface-inverse')
    expect(REGION_CAPTURE_TOKEN_STYLE).toContain('--border-on-inverse')
  })

  it('交互样式无散落硬编码色（色值仅在 REGION_CAPTURE_TOKEN_STYLE）', () => {
    const src = readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), 'region-capture.ts'),
      'utf8'
    )
    const withoutToken = src.replace(
      /export const REGION_CAPTURE_TOKEN_STYLE = `[\s\S]*?`/,
      'export const REGION_CAPTURE_TOKEN_STYLE = ``'
    )
    expect(withoutToken).not.toMatch(/#[0-9a-f]{3,8}/i)
    expect(withoutToken).not.toMatch(/rgba?\(/i)
    expect(withoutToken).not.toMatch(/hsla?\(/i)
  })

  it('宽或高小于 8 CSS px 视为取消', () => {
    expect(isRegionRectTooSmall({ width: 7, height: 20 })).toBe(true)
    expect(isRegionRectTooSmall({ width: 20, height: 7 })).toBe(true)
    expect(isRegionRectTooSmall({ width: 8, height: 8 })).toBe(false)
  })

  it('拖拽起终点规范化为正向矩形', () => {
    expect(normalizeDragRect(100, 50, 40, 80)).toEqual({
      x: 40,
      y: 50,
      width: 60,
      height: 30
    })
  })
})
