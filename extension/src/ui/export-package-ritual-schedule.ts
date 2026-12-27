/**
 * 导出完成态「快递包裹」仪式时序：按真实条数生成；时长闭集对齐 motion token；总时长封顶。
 * 私有档下沉本文件（对齐设计标准 §5.4 demo/局部私有档）；CSS/WAAPI 只吃 transform/opacity。
 */

/** 对齐 --motion-duration-* / --motion-stagger-step 字面（ms）。 */
export const EXPORT_PACKAGE_RITUAL_MS = {
  fast: 100,
  short: 150,
  panel: 200,
  medium: 250,
  slow: 300,
  stagger: 40,
  pulse: 1200,
  breathe: 2400
} as const

/** 总墙钟封顶 = breathe。 */
export const EXPORT_PACKAGE_RITUAL_TOTAL_CAP_MS = EXPORT_PACKAGE_RITUAL_MS.breathe

/** 前几条逐条投掷上限；超出走汇流成股。 */
export const EXPORT_PACKAGE_RITUAL_INDIVIDUAL_MAX = 4

/** 视觉投掷槽上限（真实条数可更大；多出的进 stream 股）。 */
export const EXPORT_PACKAGE_RITUAL_VISUAL_THROW_MAX = EXPORT_PACKAGE_RITUAL_INDIVIDUAL_MAX

export type ExportPackageRitualThrowKind = 'individual' | 'stream'

export type ExportPackageRitualThrowCue = {
  /** 视觉槽序号（0-based；stream 为汇流股的视觉索引） */
  visualIndex: number
  /** 对应真实条目序（stream 取该股代表条） */
  itemIndex: number
  delayMs: number
  durationMs: number
  kind: ExportPackageRitualThrowKind
}

export type ExportPackageRitualSchedule = {
  itemCount: number
  throws: ExportPackageRitualThrowCue[]
  /** 是否含汇流股（itemCount > individual max） */
  hasStream: boolean
  sealAtMs: number
  sealDurationMs: number
  labelAtMs: number
  labelDurationMs: number
  doneAtMs: number
  totalMs: number
  /** 是否因封顶压缩过 */
  capped: boolean
  /** reduced-motion：直接完成态 */
  reducedMotion: boolean
}

export type BuildExportPackageRitualScheduleInput = {
  itemCount: number
  /** 默认 false；true → totalMs=0、直落 done */
  reducedMotion?: boolean
  /** 测试可注入；默认 EXPORT_PACKAGE_RITUAL_TOTAL_CAP_MS */
  totalCapMs?: number
}

function clampNonNegInt(n: number): number {
  if (!Number.isFinite(n) || n <= 0) return 0
  return Math.floor(n)
}

/** 飞入幕 DOM 槽：前几条逐条 + 超量一条汇流股（与真实条数联动）。 */
export type ExportPackageRitualFlySlots = {
  itemCount: number
  individualCount: number
  hasStream: boolean
  /** 视觉飞入节点数 = individualCount + (hasStream ? 1 : 0) */
  flyElementCount: number
}

/** 由真实条数解析飞入元素槽（组件 v-for 与契约同源）。 */
export function resolveExportPackageRitualFlySlots(itemCount: number): ExportPackageRitualFlySlots {
  const n = clampNonNegInt(itemCount)
  const individualCount = Math.min(n, EXPORT_PACKAGE_RITUAL_INDIVIDUAL_MAX)
  const hasStream = n > EXPORT_PACKAGE_RITUAL_INDIVIDUAL_MAX
  return {
    itemCount: n,
    individualCount,
    hasStream,
    flyElementCount: individualCount + (hasStream ? 1 : 0)
  }
}

/**
 * 按真实条数生成投掷 / 封箱 / 贴标时序。
 * 前 INDIVIDUAL_MAX 条逐条；其余压缩进一条 stream 股；总时长 ≤ cap。
 */
export function buildExportPackageRitualSchedule(
  input: BuildExportPackageRitualScheduleInput
): ExportPackageRitualSchedule {
  const itemCount = clampNonNegInt(input.itemCount)
  const totalCapMs = input.totalCapMs ?? EXPORT_PACKAGE_RITUAL_TOTAL_CAP_MS
  const reducedMotion = Boolean(input.reducedMotion)
  const slots = resolveExportPackageRitualFlySlots(itemCount)

  if (reducedMotion) {
    return {
      itemCount,
      throws: [],
      hasStream: false,
      sealAtMs: 0,
      sealDurationMs: 0,
      labelAtMs: 0,
      labelDurationMs: 0,
      doneAtMs: 0,
      totalMs: 0,
      capped: false,
      reducedMotion: true
    }
  }

  const individualCount = slots.individualCount
  const streamCount = Math.max(0, itemCount - individualCount)
  const hasStream = slots.hasStream

  const throws: ExportPackageRitualThrowCue[] = []
  const individualGap = EXPORT_PACKAGE_RITUAL_MS.short
  const throwDur = EXPORT_PACKAGE_RITUAL_MS.slow

  for (let i = 0; i < individualCount; i += 1) {
    throws.push({
      visualIndex: i,
      itemIndex: i,
      delayMs: i * individualGap,
      durationMs: throwDur,
      kind: 'individual'
    })
  }

  let throwsEndMs = individualCount === 0 ? 0 : (individualCount - 1) * individualGap + throwDur

  if (hasStream) {
    // 汇流股：条数越多窗口越长，但仍受 pulse 与后续封箱预算约束
    const density = Math.min(1, streamCount / 32)
    const streamDur = Math.round(
      EXPORT_PACKAGE_RITUAL_MS.medium +
        density * (EXPORT_PACKAGE_RITUAL_MS.pulse - EXPORT_PACKAGE_RITUAL_MS.medium)
    )
    const streamDelay = throwsEndMs === 0 ? 0 : throwsEndMs - EXPORT_PACKAGE_RITUAL_MS.fast
    throws.push({
      visualIndex: individualCount,
      itemIndex: individualCount,
      delayMs: Math.max(0, streamDelay),
      durationMs: streamDur,
      kind: 'stream'
    })
    throwsEndMs = Math.max(throwsEndMs, streamDelay + streamDur)
  }

  let sealDurationMs: number = EXPORT_PACKAGE_RITUAL_MS.medium
  let labelDurationMs: number = EXPORT_PACKAGE_RITUAL_MS.slow
  const settleMs = EXPORT_PACKAGE_RITUAL_MS.panel

  let sealAtMs = throwsEndMs + EXPORT_PACKAGE_RITUAL_MS.fast
  let labelAtMs = sealAtMs + sealDurationMs
  let doneAtMs = labelAtMs + labelDurationMs + settleMs
  let capped = false

  if (doneAtMs > totalCapMs && doneAtMs > 0) {
    capped = true
    const scale = totalCapMs / doneAtMs
    for (const cue of throws) {
      cue.delayMs = Math.round(cue.delayMs * scale)
      cue.durationMs = Math.max(EXPORT_PACKAGE_RITUAL_MS.fast, Math.round(cue.durationMs * scale))
    }
    sealAtMs = Math.round(sealAtMs * scale)
    sealDurationMs = Math.max(EXPORT_PACKAGE_RITUAL_MS.fast, Math.round(sealDurationMs * scale))
    labelAtMs = sealAtMs + sealDurationMs
    labelDurationMs = Math.max(EXPORT_PACKAGE_RITUAL_MS.fast, Math.round(labelDurationMs * scale))
    doneAtMs = Math.min(totalCapMs, labelAtMs + labelDurationMs + Math.round(settleMs * scale))
  }

  return {
    itemCount,
    throws,
    hasStream,
    sealAtMs,
    sealDurationMs,
    labelAtMs,
    labelDurationMs,
    doneAtMs,
    totalMs: doneAtMs,
    capped,
    reducedMotion: false
  }
}

/** 跳过：直落完成态时序（保留条数元数据）。 */
export function skipExportPackageRitualSchedule(
  schedule: ExportPackageRitualSchedule
): ExportPackageRitualSchedule {
  return {
    itemCount: schedule.itemCount,
    throws: [],
    hasStream: false,
    sealAtMs: 0,
    sealDurationMs: 0,
    labelAtMs: 0,
    labelDurationMs: 0,
    doneAtMs: 0,
    totalMs: 0,
    capped: schedule.capped,
    reducedMotion: schedule.reducedMotion
  }
}
