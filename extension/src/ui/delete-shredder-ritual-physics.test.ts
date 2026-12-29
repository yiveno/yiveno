/**
 * 删除碎纸 · 共享纸条物理参数上限契约。
 */
import { describe, expect, it } from 'vitest'

import {
  assertDeleteShredderPhysicsInvariants,
  DETAIL_DELETE_AUTO_RETURN_DELAY_MS,
  DETAIL_LONG_TOTAL_CAP_MS,
  DETAIL_STRIP_MAX_DRIFT_PX,
  DETAIL_STRIP_MAX_ROT_DEG,
  listBatchTotalMs,
  listRowRitualBudgetMs,
  LIST_BATCH_TOTAL_CAP_MS,
  LIST_CUTLINES_MS,
  LIST_PILE_DWELL_MS,
  LIST_ROW_STAGGER_MS,
  LIST_STRIP_DROOP_MS,
  LIST_STRIP_STAGGER_STEP_MS,
  resolveDetailStripVisualWidth,
  resolveStripLayout,
  STRIP_OPACITY_LOCKED,
  STRIP_TARGET_WIDTH_PX,
  STRIP_WIDTH_MAX_PX,
  STRIP_WIDTH_MIN_PX
} from '@/ui/delete-shredder-ritual-physics'

describe('delete-shredder-ritual-physics', () => {
  it('纸条宽/错峰/opacity/旋转横漂上限满足规格', () => {
    expect(() => assertDeleteShredderPhysicsInvariants()).not.toThrow()
    expect(STRIP_TARGET_WIDTH_PX).toBeGreaterThanOrEqual(STRIP_WIDTH_MIN_PX)
    expect(STRIP_TARGET_WIDTH_PX).toBeLessThanOrEqual(STRIP_WIDTH_MAX_PX)
    expect(LIST_STRIP_STAGGER_STEP_MS).toBeGreaterThanOrEqual(20)
    expect(LIST_STRIP_STAGGER_STEP_MS).toBeLessThanOrEqual(40)
    expect(STRIP_OPACITY_LOCKED).toBe(1)
    expect(DETAIL_STRIP_MAX_ROT_DEG).toBeLessThanOrEqual(2)
    expect(DETAIL_STRIP_MAX_DRIFT_PX).toBeLessThanOrEqual(2)
    expect(DETAIL_STRIP_MAX_ROT_DEG).toBe(1.8)
    expect(DETAIL_STRIP_MAX_DRIFT_PX).toBe(1.8)
  })

  it('列表布局条宽落在 7–9；详情视觉宽同族', () => {
    for (const w of [320, 376, 430, 510, 640]) {
      const layout = resolveStripLayout(w, 8)
      expect(layout.stripW).toBeGreaterThanOrEqual(STRIP_WIDTH_MIN_PX)
      expect(layout.stripW).toBeLessThanOrEqual(STRIP_WIDTH_MAX_PX)
      const detail = resolveStripLayout(w, STRIP_TARGET_WIDTH_PX)
      const visual = resolveDetailStripVisualWidth(detail.stripW)
      expect(visual).toBeGreaterThanOrEqual(7.2)
      expect(visual).toBeLessThanOrEqual(8.8)
    }
  })

  it('列表节拍：切线 300 / 错峰 36 / 垂落 650 / 堆积 350；单行 1696；封顶 3s', () => {
    expect(LIST_CUTLINES_MS).toBe(300)
    expect(LIST_STRIP_STAGGER_STEP_MS).toBe(36)
    expect(LIST_STRIP_DROOP_MS).toBe(650)
    expect(LIST_PILE_DWELL_MS).toBe(350)
    expect(LIST_ROW_STAGGER_MS).toBe(80)
    expect(LIST_BATCH_TOTAL_CAP_MS).toBe(3000)
    expect(listRowRitualBudgetMs()).toBe(1696)
    expect(listBatchTotalMs(50)).toBeLessThanOrEqual(3000)
    expect(DETAIL_LONG_TOTAL_CAP_MS).toBe(1800)
    expect(DETAIL_DELETE_AUTO_RETURN_DELAY_MS).toBe(600)
  })
})
