import { describe, expect, it } from 'vitest'

import { isRegionRectTooSmall, normalizeDragRect } from '@/content/selection-toolbar/region-capture'

describe('region-capture 取消与几何', () => {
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
