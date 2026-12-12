/**
 * DEV CLS 探针：Layout Instability 条目聚合与阈值判定（纯函数，可单测）。
 * 口径对齐设计标准 §5.7：累计分只计 `hadRecentInput === false`。
 */

/** 单条 layout-shift 结构化记录 */
export type ClsProbeEntry = {
  /** LayoutShift.value */
  value: number
  /** performance.now() 起点（条目 startTime） */
  startTime: number
  /** Date.now() 落盘时刻 */
  recordedAt: number
  /** 用户手势窗口内偏移 → §5.7 不计分 */
  hadRecentInput: boolean
  /** 偏移源元素选择器（尽力；无则空） */
  sources: string[]
  /** 页面标识（pathname 或壳名） */
  page: string
}

/** 会话累计态 */
export type ClsProbeState = {
  entries: ClsProbeEntry[]
  /** 仅 !hadRecentInput 的 value 之和 */
  cumulativeScore: number
}

export const CLS_PROBE_STORAGE_KEY = 'yiveno.dev.clsProbe.v1'

/** 单条 warn 阈值 */
export const CLS_PROBE_WARN_SINGLE = 0.01
/** 累计 warn 阈值（仅计分条目） */
export const CLS_PROBE_WARN_CUMULATIVE = 0.05
/** 会话最多保留条目，防 storage 膨胀 */
export const CLS_PROBE_MAX_ENTRIES = 200

export function createEmptyClsProbeState(): ClsProbeState {
  return { entries: [], cumulativeScore: 0 }
}

/** 是否计入 CLS 分（§5.7：hadRecentInput 不计） */
export function isScoreableClsEntry(entry: Pick<ClsProbeEntry, 'hadRecentInput'>): boolean {
  return entry.hadRecentInput === false
}

/** 由条目列表重算累计分 */
export function computeClsCumulativeScore(entries: readonly ClsProbeEntry[]): number {
  let sum = 0
  for (const entry of entries) {
    if (isScoreableClsEntry(entry)) {
      sum += entry.value
    }
  }
  return sum
}

export type ClsProbeWarnKind = 'single' | 'cumulative'

export type AppendClsProbeResult = {
  state: ClsProbeState
  /** 本条触发的阈值告警（可多条） */
  warns: ClsProbeWarnKind[]
}

/**
 * 追加一条偏移：更新列表与累计分，并判定阈值。
 * hadRecentInput 条目仍落库（便于 Probe Console 对照），但不计入 cumulativeScore。
 */
export function appendClsProbeEntry(
  prev: ClsProbeState,
  entry: ClsProbeEntry
): AppendClsProbeResult {
  const entries = [...prev.entries, entry]
  const trimmed =
    entries.length > CLS_PROBE_MAX_ENTRIES
      ? entries.slice(entries.length - CLS_PROBE_MAX_ENTRIES)
      : entries
  const cumulativeScore = computeClsCumulativeScore(trimmed)
  const state: ClsProbeState = { entries: trimmed, cumulativeScore }

  const warns: ClsProbeWarnKind[] = []
  if (isScoreableClsEntry(entry) && entry.value > CLS_PROBE_WARN_SINGLE) {
    warns.push('single')
  }
  if (cumulativeScore > CLS_PROBE_WARN_CUMULATIVE) {
    warns.push('cumulative')
  }
  return { state, warns }
}

/** 清零 */
export function clearClsProbeState(): ClsProbeState {
  return createEmptyClsProbeState()
}
