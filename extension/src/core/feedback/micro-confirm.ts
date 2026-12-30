/**
 * 操作反馈提示集合（五层定义）与微确认 / 散花核心参数（单一事实来源）。
 *
 * 数值严格搬运自 artifacts/micro-confirm/preview.html 定版，禁止各页面私有改档：
 * - 动画总开关（interfaceAnimationPreference）不关闭微确认；
 * - prefers-reduced-motion: reduce 时：散花关闭、直接瞬换对勾/红叉，保留 1.2s / 1.5s 停留；
 * - 失败态严禁散花，仅显示红叉 1.5s。
 */

/** 操作反馈提示集合五层定义。 */
export type OperationFeedbackTier =
  | 'micro_confirm' // L1：纯本地极快常规操作（收藏 / 置顶 / 重命名 / 批注 / 即时设置）
  | 'confetti' // L2：复制类（全站复制成功）与低频正向节点（首次保存 / 导入完成 / 导出完成 / 里程碑条数）
  | 'in_progress' // L3：耗时可感知异步过程（加载 / 刷新 / 解析 / 云同步）
  | 'ritual' // L4：高权重交付或不可逆收尾（包裹导出 / 拆箱导入 / 碎纸删除）
  | 'error' // L5：本地瞬时失败红叉 1.5s 或持久错误归因（字段错 / 横幅 / Toast）

export type MicroConfirmState = 'idle' | 'success' | 'error'
export type MicroConfirmOutcome = 'success' | 'error'

/** 描边与 morph 时序（ms；对齐 preview.html 定版） */
export const MICRO_CONFIRM_DRAW_MS = 200 as const
export const MICRO_CONFIRM_CROSS_STROKE_MS = 150 as const
export const MICRO_CONFIRM_CROSS_SECOND_DELAY_MS = 50 as const
export const MICRO_CONFIRM_MORPH_OUT_MS = 110 as const
export const MICRO_CONFIRM_RESTORE_MS = 150 as const

/** 停留时长（ms；成功 1.2s，失败 1.5s） */
export const MICRO_CONFIRM_SUCCESS_HOLD_MS = 1200 as const
export const MICRO_CONFIRM_ERROR_HOLD_MS = 1500 as const

/** 上浮状态文案参数（Teleport→body 的 fixed 浮层；不写死业务文案，由调用方传 label） */
export const MICRO_CONFIRM_LABEL_FLOAT_PX = 6 as const
/** icon 与浮文间距（正上方留空以免遮挡原控件；CSS --mc-label-gap 须同值） */
export const MICRO_CONFIRM_LABEL_GAP_PX = 16 as const
export const MICRO_CONFIRM_LABEL_ENTER_MS = 150 as const
export const MICRO_CONFIRM_LABEL_EXIT_MS = 150 as const
/** 视口边缘安全距（近顶翻边 / 左右钳制） */
export const MICRO_CONFIRM_LABEL_EDGE_PAD_PX = 8 as const

export type MicroConfirmLabelAlign = 'center' | 'end'

export type MicroConfirmLabelPlacementInput = {
  stage: { left: number; top: number; right: number; bottom: number; width: number }
  labelSize: { width: number; height: number }
  viewport: { width: number; height: number }
  align: MicroConfirmLabelAlign
  gapPx?: number
  edgePadPx?: number
}

export type MicroConfirmLabelPlacement = {
  side: 'above' | 'below'
  /**
   * CSS `left` 锚点（配合 transform）：
   * - center → 控件水平中点 + `translateX(-50%)`（正上方居中，宽变也不偏）
   * - end → 控件右缘 + `translateX(-100%)`
   */
  left: number
  top: number
}

/**
 * 计算浮现文案 fixed 坐标：
 * - 默认贴 icon 正上方居中；近顶不够高则翻到下方；
 * - 水平按 center/end 锚定后钳进视口左右安全区（锚点制，避免量宽偏小导致视觉偏右）。
 */
export function resolveMicroConfirmLabelPlacement(
  input: MicroConfirmLabelPlacementInput
): MicroConfirmLabelPlacement {
  const gapPx = input.gapPx ?? MICRO_CONFIRM_LABEL_GAP_PX
  const edgePadPx = input.edgePadPx ?? MICRO_CONFIRM_LABEL_EDGE_PAD_PX
  const { stage, labelSize, viewport, align } = input

  const needAbove = labelSize.height + gapPx + edgePadPx
  const side: 'above' | 'below' = stage.top >= needAbove ? 'above' : 'below'
  const unclampedTop =
    side === 'above' ? stage.top - gapPx - labelSize.height : stage.bottom + gapPx
  const maxTop = Math.max(edgePadPx, viewport.height - edgePadPx - labelSize.height)
  const top = Math.min(Math.max(unclampedTop, edgePadPx), maxTop)

  if (align === 'end') {
    // left = 浮层右缘；配合 translateX(-100%)
    const preferred = stage.right
    const minLeft = edgePadPx + labelSize.width
    const maxLeft = Math.max(minLeft, viewport.width - edgePadPx)
    return {
      side,
      left: Math.min(Math.max(preferred, minLeft), maxLeft),
      top
    }
  }

  // left = 浮层水平中点；配合 translateX(-50%)
  const mid = stage.left + stage.width / 2
  const half = labelSize.width / 2
  const minMid = edgePadPx + half
  const maxMid = Math.max(minMid, viewport.width - edgePadPx - half)
  return {
    side,
    left: Math.min(Math.max(mid, minMid), maxMid),
    top
  }
}

/** 散花粒子参数（严格对齐 preview.html 定版：12 粒 · 4px · 600ms · 360° 四周散开） */
export const MICRO_CONFIRM_CONFETTI_COUNT = 12 as const
export const MICRO_CONFIRM_CONFETTI_BASE_SIZE_PX = 4 as const
export const MICRO_CONFIRM_CONFETTI_DURATION_MS = 600 as const
export const MICRO_CONFIRM_CONFETTI_RADIUS_MIN_PX = 22 as const
export const MICRO_CONFIRM_CONFETTI_RADIUS_SPAN_PX = 16 as const
export const MICRO_CONFIRM_CONFETTI_DRIFT_MIN_PX = 3 as const
export const MICRO_CONFIRM_CONFETTI_DRIFT_SPAN_PX = 3 as const
export const MICRO_CONFIRM_CONFETTI_JITTER_DEG = 20 as const

/** Lucide 顺向描边路径（viewBox 0 0 24 24，pathLength=1） */
export const MICRO_CONFIRM_CHECK_PATH = 'M4 12.5 9.25 17.75 20 6.5' as const
export const MICRO_CONFIRM_CROSS_PATH_1 = 'M6 6 18 18' as const
export const MICRO_CONFIRM_CROSS_PATH_2 = 'M18 6 6 18' as const

/** 重点本累计条数里程碑刻度（跨过任一刻度时触发 L2 散花） */
export const MICRO_CONFIRM_MILESTONE_THRESHOLDS = [10, 50, 100, 200, 500, 1000] as const

export type MicroConfirmBehavior = {
  holdMs: number
  shouldBurstConfetti: boolean
  instantSwap: boolean
}

/**
 * 解析微确认单次触发行为：
 * - 不受界面动画总开关影响（仅跟 prefers-reduced-motion）；
 * - 失败态永远不散花；
 * - Reduced Motion 时关闭散花并直接瞬换图标，停留时长不变。
 */
export function resolveMicroConfirmBehavior(input: {
  outcome: MicroConfirmOutcome
  confetti?: boolean
  reducedMotion: boolean
}): MicroConfirmBehavior {
  const isSuccess = input.outcome === 'success'
  return {
    holdMs: isSuccess ? MICRO_CONFIRM_SUCCESS_HOLD_MS : MICRO_CONFIRM_ERROR_HOLD_MS,
    shouldBurstConfetti: isSuccess && input.confetti === true && !input.reducedMotion,
    instantSwap: input.reducedMotion
  }
}

export type SaveCelebrationKind = 'first_save' | 'milestone' | 'micro_confirm'

/**
 * 根据保存前后有效条数判定反馈层级：
 * - 0 → ≥1：首次保存（L2 散花）
 * - 跨过里程碑刻度（10/50/100/200/500/1000）：里程碑（L2 散花）
 * - 其余日常保存：静默微确认（L1）
 */
export function resolveSaveCelebrationKind(
  previousCount: number | null | undefined,
  nextCount: number | null | undefined
): SaveCelebrationKind {
  if (
    typeof previousCount !== 'number' ||
    typeof nextCount !== 'number' ||
    !Number.isFinite(previousCount) ||
    !Number.isFinite(nextCount) ||
    nextCount <= previousCount
  ) {
    return 'micro_confirm'
  }
  if (previousCount <= 0 && nextCount >= 1) {
    return 'first_save'
  }
  for (const threshold of MICRO_CONFIRM_MILESTONE_THRESHOLDS) {
    if (previousCount < threshold && nextCount >= threshold) {
      return 'milestone'
    }
  }
  return 'micro_confirm'
}
