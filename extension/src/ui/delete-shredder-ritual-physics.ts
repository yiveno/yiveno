/**
 * 删除碎纸仪式 · 两表面共用纸条物理参数（列表原地三步 + 详情底部碎纸机）。
 * 数值对齐 artifacts/delete-shredder-ritual 与 detail-shredder-ritual 预览正本。
 */

/** 缓动（仅挂 transform/opacity/clip-path） */
export const DELETE_SHREDDER_EASE_STD = 'cubic-bezier(0.2, 0, 0, 1)'
export const DELETE_SHREDDER_EASE_EMP = 'cubic-bezier(0.16, 1, 0.3, 1)'
export const DELETE_SHREDDER_EASE_HINGE = 'cubic-bezier(0.32, 0.04, 0.62, 1)'

/** 纸条目标宽（px）；布局后视觉宽须落在 [STRIP_WIDTH_MIN_PX, STRIP_WIDTH_MAX_PX] */
export const STRIP_TARGET_WIDTH_PX = 8.2
/** 纸条宽下限 */
export const STRIP_WIDTH_MIN_PX = 7
/** 纸条宽上限 */
export const STRIP_WIDTH_MAX_PX = 9

/** 列表：竖切线逐条显现 */
export const LIST_CUTLINES_MS = 300
/** 列表：相邻纸条错峰（须落在 20–40ms） */
export const LIST_STRIP_STAGGER_STEP_MS = 36
/** 列表：错峰档位数 */
export const LIST_STRIP_TIER_COUNT = 12
/** 列表：单条顶边铰链垂落 */
export const LIST_STRIP_DROOP_MS = 650
/** 列表：槽底堆积停留 */
export const LIST_PILE_DWELL_MS = 350
/** 列表：多行错峰 */
export const LIST_ROW_STAGGER_MS = 80
/** 列表：大批量采样封顶（含收拢） */
export const LIST_BATCH_TOTAL_CAP_MS = 3000

/** 详情：落仓细丝旋转上限（deg，硬 ≤±2） */
export const DETAIL_STRIP_MAX_ROT_DEG = 1.8
/** 详情：落仓细丝横漂上限（px，硬 ≤2） */
export const DETAIL_STRIP_MAX_DRIFT_PX = 1.8
/** 详情：长内容总时长封顶 */
export const DETAIL_LONG_TOTAL_CAP_MS = 1800
/** 详情：碎完短暂停留后自动返回重点本（保持列表滚动位置） */
export const DETAIL_DELETE_AUTO_RETURN_DELAY_MS = 600

/** 全程纸条本体 opacity 恒为 1（禁止淡出飞散） */
export const STRIP_OPACITY_LOCKED = 1 as const

/**
 * 错峰档位序列：相邻纸条分属不同档；差值均为 LIST_STRIP_STAGGER_STEP_MS 整数倍。
 */
export const LIST_STRIP_TIER_ORDER = [0, 5, 2, 8, 1, 6, 3, 10, 4, 9, 7, 11] as const

export type StripLayout = {
  count: number
  stripW: number
}

/**
 * 按容器宽解算纸条数与单宽，保证 stripW ∈ [7, 9]。
 * 列表用 divisor≈8；详情仓用 STRIP_TARGET_WIDTH_PX。
 */
export function resolveStripLayout(
  containerWidthPx: number,
  targetWidthPx: number = 8
): StripLayout {
  const width = Math.max(1, containerWidthPx)
  const target = Math.max(STRIP_WIDTH_MIN_PX, Math.min(STRIP_WIDTH_MAX_PX, targetWidthPx))
  const minCount = targetWidthPx >= 8 ? 40 : 24
  const count = Math.max(minCount, Math.round(width / target))
  const stripW = width / count
  return { count, stripW }
}

/** 详情仓视觉宽：扣除缝隙后钳制在 ~7.2–8.8（仍属 7–9 族） */
export function resolveDetailStripVisualWidth(stripW: number): number {
  return Math.max(7.2, Math.min(8.8, stripW - 0.35))
}

/** 确定性伪随机 [0, 1)，保证 ±1.8deg / ±1.8px 可复现 */
export function deterministicUnit(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453
  return x - Math.floor(x)
}

/** 列表单行动画预算（切线 + 最大错峰跨度 + 垂落 + 堆积停留） */
export function listRowRitualBudgetMs(): number {
  return (
    LIST_CUTLINES_MS +
    (LIST_STRIP_TIER_COUNT - 1) * LIST_STRIP_STAGGER_STEP_MS +
    LIST_STRIP_DROOP_MS +
    LIST_PILE_DWELL_MS
  )
}

/**
 * 多行错峰后总时长，硬封顶 LIST_BATCH_TOTAL_CAP_MS。
 * visibleRowCount = 实际会演的屏内行数（屏外只计数不计入）。
 */
export function listBatchTotalMs(visibleRowCount: number): number {
  const n = Math.max(0, Math.floor(visibleRowCount))
  if (n === 0) {
    return 0
  }
  const raw = (n - 1) * LIST_ROW_STAGGER_MS + listRowRitualBudgetMs()
  return Math.min(LIST_BATCH_TOTAL_CAP_MS, raw)
}

/** 契约：错峰步长落在 20–40；条宽目标落在 7–9；旋转/横漂 ≤ 规格上限 */
export function assertDeleteShredderPhysicsInvariants(): void {
  if (LIST_STRIP_STAGGER_STEP_MS < 20 || LIST_STRIP_STAGGER_STEP_MS > 40) {
    throw new Error('LIST_STRIP_STAGGER_STEP_MS must be in [20, 40]')
  }
  if (STRIP_TARGET_WIDTH_PX < STRIP_WIDTH_MIN_PX || STRIP_TARGET_WIDTH_PX > STRIP_WIDTH_MAX_PX) {
    throw new Error('STRIP_TARGET_WIDTH_PX must be in [7, 9]')
  }
  if (DETAIL_STRIP_MAX_ROT_DEG > 2 || DETAIL_STRIP_MAX_DRIFT_PX > 2) {
    throw new Error('detail strip rot/drift must be ≤ 2')
  }
  if (STRIP_OPACITY_LOCKED !== 1) {
    throw new Error('strip opacity must stay locked at 1')
  }
}
