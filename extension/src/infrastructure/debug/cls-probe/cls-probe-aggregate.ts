/**
 * DEV CLS 探针：Layout Instability 条目聚合与阈值判定（纯函数，可单测）。
 * 口径对齐设计标准 §5.7：累计分只计 `hadRecentInput === false`。
 * warn 累计按单个文档（documentId）；旧条目无 documentId 不污染新文档累计。
 *
 * 降噪（不丢信息）：同 page + sources（同 documentId）只落首条；
 * 后续同源更新 repeatCount / maxValue，并照常累加 cumulative；
 * 新来源或单条 > CLS_PROBE_WARN_SINGLE_ESCALATE 立即 single warn；
 * cumulative 跨阈一次性 warn 保留。
 */

/** 单条 layout-shift 结构化记录（同源可就地聚合） */
export type ClsProbeEntry = {
  /** LayoutShift.value（首条；聚合后仍为首次观测值） */
  value: number
  /** 同源观测到的最大单条 value（含首条） */
  maxValue: number
  /** 同源命中次数（含首条，≥1） */
  repeatCount: number
  /**
   * 该组已计入 cumulative 的 scoreable 分之和（hadRecentInput 条为 0）。
   * 旧会话条目可缺省 → 重算时退回 `value`。
   */
  scoreSum: number
  /** performance.now() 起点（条目 startTime；首条） */
  startTime: number
  /** Date.now() 落盘时刻（末次同源更新时刷新） */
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

/** 单条 warn 阈值（新来源首报） */
export const CLS_PROBE_WARN_SINGLE = 0.01
/**
 * 同源复报升级阈值：同 page+sources 已记过时，仅当本条 value 超过此值才再 single warn。
 */
export const CLS_PROBE_WARN_SINGLE_ESCALATE = 0.05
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

/** 同源键：排序后的 sources，避免顺序抖动拆组 */
export function clsProbeSourcesKey(sources: readonly string[]): string {
  return [...sources].sort().join('\u0001')
}

/** 同 page + sources + documentId（缺省 documentId 互相匹配缺省） */
export function isSameClsProbeSourceGroup(
  a: Pick<ClsProbeEntry, 'page' | 'sources' | 'documentId'>,
  b: Pick<ClsProbeEntry, 'page' | 'sources' | 'documentId'>
): boolean {
  if (a.page !== b.page) {
    return false
  }
  if ((a.documentId ?? '') !== (b.documentId ?? '')) {
    return false
  }
  return clsProbeSourcesKey(a.sources) === clsProbeSourcesKey(b.sources)
}

/**
 * 由条目列表重算累计分。
 * 传入 documentId 时：只计同 id 的 scoreable；无 documentId 的旧条目不计入（不污染新文档）。
 * 未传 documentId：兼容旧口径，计全部 scoreable（含无 documentId 旧条）。
 * 同源聚合条用 `scoreSum`（缺省退回 `value`，兼容旧会话）。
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
    sum +=
      typeof entry.scoreSum === 'number' && Number.isFinite(entry.scoreSum)
        ? entry.scoreSum
        : entry.value
  }
  return sum
}

export type ClsProbeWarnKind = 'single' | 'cumulative'

export type AppendClsProbeResult = {
  state: ClsProbeState
  /** 本条触发的阈值告警（可多条） */
  warns: ClsProbeWarnKind[]
  /** 是否命中已有同源组（聚合更新，非新条目） */
  aggregated: boolean
}

/** append 入参：maxValue / repeatCount / scoreSum 可由运行时省略，函数内补齐 */
export type ClsProbeEntryInput = Omit<ClsProbeEntry, 'maxValue' | 'repeatCount' | 'scoreSum'> &
  Partial<Pick<ClsProbeEntry, 'maxValue' | 'repeatCount' | 'scoreSum'>>

function normalizeIncoming(entry: ClsProbeEntryInput): ClsProbeEntry {
  const value = entry.value
  const scoreable = isScoreableClsEntry(entry)
  return {
    ...entry,
    value,
    maxValue: entry.maxValue ?? value,
    repeatCount: entry.repeatCount ?? 1,
    scoreSum: entry.scoreSum ?? (scoreable ? value : 0)
  }
}

/**
 * 追加一条偏移：更新列表与（本条文档）累计分，并判定阈值。
 * 同源（同 page+sources+documentId）：只更新首条的 repeatCount/maxValue/scoreSum，不新开条目。
 * hadRecentInput 条目仍落库（便于 Probe Console 对照），但不计入 cumulativeScore。
 * cumulative warn 仅在跨过 0.05 阈值时发一次；超阈后同文档后续条目不重复。
 */
export function appendClsProbeEntry(
  prev: ClsProbeState,
  rawEntry: ClsProbeEntryInput
): AppendClsProbeResult {
  const entry = normalizeIncoming(rawEntry)
  const docId = entry.documentId
  const prevScore =
    docId != null
      ? computeClsCumulativeScore(prev.entries, docId)
      : computeClsCumulativeScore(prev.entries)

  const existingIndex = prev.entries.findIndex(e => isSameClsProbeSourceGroup(e, entry))
  let entries: ClsProbeEntry[]
  let aggregated = false

  if (existingIndex >= 0) {
    aggregated = true
    entries = prev.entries.map((prevEntry, i) => {
      if (i !== existingIndex) {
        return prevEntry
      }
      const prevScoreSum =
        typeof prevEntry.scoreSum === 'number' && Number.isFinite(prevEntry.scoreSum)
          ? prevEntry.scoreSum
          : prevEntry.value
      return {
        ...prevEntry,
        maxValue: Math.max(prevEntry.maxValue ?? prevEntry.value, entry.value),
        repeatCount: (prevEntry.repeatCount ?? 1) + 1,
        recordedAt: entry.recordedAt,
        scoreSum: prevScoreSum + (isScoreableClsEntry(entry) ? entry.value : 0)
      }
    })
  } else {
    entries = [...prev.entries, entry]
  }

  const trimmed =
    entries.length > CLS_PROBE_MAX_ENTRIES
      ? entries.slice(entries.length - CLS_PROBE_MAX_ENTRIES)
      : entries

  const cumulativeScore =
    docId != null ? computeClsCumulativeScore(trimmed, docId) : computeClsCumulativeScore(trimmed)

  const state: ClsProbeState = {
    entries: trimmed,
    cumulativeScore,
    ...(docId != null ? { cumulativeDocumentId: docId } : {})
  }

  const warns: ClsProbeWarnKind[] = []
  const scoreable = isScoreableClsEntry(entry)
  if (scoreable) {
    if (!aggregated && entry.value > CLS_PROBE_WARN_SINGLE) {
      warns.push('single')
    } else if (aggregated && entry.value > CLS_PROBE_WARN_SINGLE_ESCALATE) {
      warns.push('single')
    }
  }
  if (
    scoreable &&
    prevScore <= CLS_PROBE_WARN_CUMULATIVE &&
    cumulativeScore > CLS_PROBE_WARN_CUMULATIVE
  ) {
    warns.push('cumulative')
  }

  return { state, warns, aggregated }
}

/** 清零 */
export function clearClsProbeState(): ClsProbeState {
  return createEmptyClsProbeState()
}
