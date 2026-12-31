import { describe, expect, it } from 'vitest'

import {
  HEADING_SCALE_HOVER_INTENT_MS,
  HEADING_SCALE_LANDING_FLASH_MS,
  HEADING_SCALE_PANEL_ENTER_MS,
  HEADING_SCALE_PANEL_LEAVE_MS,
  HEADING_SCALE_SCROLL_MAX_MS,
  HEADING_SCALE_TICK_HOVER_MS,
  easeOutCubic,
  resolveHeadingScaleScrollDurationMs,
  shouldAnimateHeadingScale
} from '@/pages/detail/heading-scale/heading-scale-motion'

describe('heading-scale-motion', () => {
  it('时长常量锁定', () => {
    expect(HEADING_SCALE_HOVER_INTENT_MS).toBe(80)
    expect(HEADING_SCALE_PANEL_ENTER_MS).toBe(180)
    expect(HEADING_SCALE_PANEL_LEAVE_MS).toBe(120)
    expect(HEADING_SCALE_TICK_HOVER_MS).toBe(150)
    expect(HEADING_SCALE_SCROLL_MAX_MS).toBe(600)
    expect(HEADING_SCALE_LANDING_FLASH_MS).toBe(800)
  })

  it('滚动时长随距离增长且远距封顶 600', () => {
    expect(resolveHeadingScaleScrollDurationMs(0)).toBe(0)
    expect(resolveHeadingScaleScrollDurationMs(10)).toBeGreaterThan(0)
    expect(resolveHeadingScaleScrollDurationMs(10)).toBeLessThanOrEqual(HEADING_SCALE_SCROLL_MAX_MS)
    expect(resolveHeadingScaleScrollDurationMs(50_000)).toBe(HEADING_SCALE_SCROLL_MAX_MS)
  })

  it('easeOutCubic 边界', () => {
    expect(easeOutCubic(0)).toBe(0)
    expect(easeOutCubic(1)).toBe(1)
    expect(easeOutCubic(0.5)).toBeGreaterThan(0.5)
  })

  it('直达分支：motionEnabled=false → 不动画', () => {
    expect(shouldAnimateHeadingScale(false)).toBe(false)
    expect(shouldAnimateHeadingScale(true)).toBe(true)
  })
})
