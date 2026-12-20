/**
 * 短条几何：相对内容盒 60% 高居中；与 list-selection.css ratio token 对齐。
 */
import { describe, expect, it } from 'vitest'

import {
  LIST_SELECTION_ACCENT_HEIGHT_RATIO,
  resolveListSelectionAccentPillVars
} from '@/ui/list-selection-accent-pill'

describe('resolveListSelectionAccentPillVars', () => {
  it('高 = 内容盒 × 0.6；相对指示层顶垂直居中', () => {
    expect(LIST_SELECTION_ACCENT_HEIGHT_RATIO).toBe(0.6)
    const buttonRect = {
      top: 100,
      height: 40,
      bottom: 140,
      left: 0,
      width: 120,
      right: 120,
      x: 0,
      y: 100,
      toJSON: () => ({})
    } as DOMRect
    const vars = resolveListSelectionAccentPillVars(100, buttonRect)
    expect(vars['--list-selection-accent-height']).toBe('24px')
    expect(vars['--list-selection-accent-top']).toBe('8px')
  })

  it('指示层上延时短条仍相对内容盒居中（贴边末项）', () => {
    const buttonRect = {
      top: 120,
      height: 36,
      bottom: 156,
      left: 0,
      width: 100,
      right: 100,
      x: 0,
      y: 120,
      toJSON: () => ({})
    } as DOMRect
    // 指示层顶 = 内容盒顶（不上延标题）
    const vars = resolveListSelectionAccentPillVars(120, buttonRect)
    expect(vars['--list-selection-accent-height']).toBe('22px')
    expect(vars['--list-selection-accent-top']).toBe('7px')
  })
})
