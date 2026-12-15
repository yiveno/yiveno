/**
 * DEV CLS 探针：Layout Instability 条目聚合与阈值判定（纯函数，可单测）。
 * 口径对齐设计标准 §5.7：累计分只计 `hadRecentInput === false`。
 * warn 累计按单个文档（documentId）；旧条目无 documentId 不污染新文档累计。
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
  /** 页面标识（pathname 文件名 + 白名单 query） */
  page: string
  /**
   * 文档实例 id（安装时生成）。
   * 旧会话条目可缺省；缺省者不计入带 documentId 的新文档累计。
   */
  documentId?: string
}

/** 会话累计态（entries = 会话历史；cumulativeScore = 最近追加文档的计分累计） */
export type ClsProbeState = {
  entries: ClsProbeEntry[]
  /**
   * 与最近一次追加条目同 documentId 的计分累计（warn 口径）。
   * 非跨文档全局和；Probe Console 列表仍为会话历史。
   */
  cumulativeScore: number
  /** 与 cumulativeScore 对应的文档 id */
  cumulativeDocumentId?: string
}

export const CLS_PROBE_STORAGE_KEY = 'yiveno.dev.clsProbe.v1'

/** 单条 warn 阈值 */
export const CLS_PROBE_WARN_SINGLE = 0.01
/** 累计 warn 阈值（仅计分条目 · 同 documentId） */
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

/**
 * 由条目列表重算累计分。
 * 传入 documentId 时：只计同 id 的 scoreable；无 documentId 的旧条目不计入（不污染新文档）。
 * 未传 documentId：兼容旧口径，计全部 scoreable（含无 documentId 旧条）。
 */
export function computeClsCumulativeScore(
  entries: readonly ClsProbeEntry[],
  documentId?: string
): number {
  let sum = 0
  for (const entry of entries) {
    if (!isScoreableClsEntry(entry)) {
      continue
    }
    if (documentId != null) {
      if (entry.documentId !== documentId) {
        continue
      }
    }
    sum += entry.value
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
 * 追加一条偏移：更新列表与（本条文档）累计分，并判定阈值。
 * hadRecentInput 条目仍落库（便于 Probe Console 对照），但不计入 cumulativeScore。
 * cumulative warn 仅在跨过 0.05 阈值时发一次；超阈后同文档后续条目不重复。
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

  const docId = entry.documentId
  const prevScore =
    docId != null
      ? computeClsCumulativeScore(prev.entries, docId)
      : computeClsCumulativeScore(prev.entries)
  const cumulativeScore =
    docId != null ? computeClsCumulativeScore(trimmed, docId) : computeClsCumulativeScore(trimmed)

  const state: ClsProbeState = {
    entries: trimmed,
    cumulativeScore,
    ...(docId != null ? { cumulativeDocumentId: docId } : {})
  }

  const warns: ClsProbeWarnKind[] = []
  const scoreable = isScoreableClsEntry(entry)
  if (scoreable && entry.value > CLS_PROBE_WARN_SINGLE) {
    warns.push('single')
  }
  if (
    scoreable &&
    prevScore <= CLS_PROBE_WARN_CUMULATIVE &&
    cumulativeScore > CLS_PROBE_WARN_CUMULATIVE
  ) {
    warns.push('cumulative')
  }

  return { state, warns }
}

/** 清零 */
export function clearClsProbeState(): ClsProbeState {
  return createEmptyClsProbeState()
}
