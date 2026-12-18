/**
 * Probe Console → 读/清扩展页 CLS 探针会话态（chrome.storage.session）。
 * 与 extension `cls-probe-aggregate` 键名对齐；本包不依赖 extension 源码。
 */

export const CLS_PROBE_STORAGE_KEY = 'yiveno.dev.clsProbe.v1'

export type ClsProbeConsoleEntry = {
  value: number
  /** 同源最大单条；旧条可缺省 */
  maxValue?: number
  /** 同源命中次数；旧条可缺省 */
  repeatCount?: number
  startTime: number
  recordedAt: number
  hadRecentInput: boolean
  sources: string[]
  page: string
  /** 文档实例；旧条目可缺省 */
  documentId?: string
}

export type ClsProbeConsoleState = {
  /** 会话历史（可跨文档） */
  entries: ClsProbeConsoleEntry[]
  /**
   * 最近一次写入文档的计分累计（与扩展页 console warn 同口径；非跨文档全局和）。
   */
  cumulativeScore: number
  cumulativeDocumentId?: string
}

function emptyState(): ClsProbeConsoleState {
  return { entries: [], cumulativeScore: 0 }
}

function parseState(raw: unknown): ClsProbeConsoleState {
  if (!raw || typeof raw !== 'object') {
    return emptyState()
  }
  const bag = raw as Record<string, unknown>
  if (!Array.isArray(bag.entries) || typeof bag.cumulativeScore !== 'number') {
    return emptyState()
  }
  const entries: ClsProbeConsoleEntry[] = []
  for (const item of bag.entries) {
    if (!item || typeof item !== 'object') {
      continue
    }
    const e = item as Record<string, unknown>
    if (
      typeof e.value !== 'number' ||
      typeof e.startTime !== 'number' ||
      typeof e.recordedAt !== 'number' ||
      typeof e.hadRecentInput !== 'boolean' ||
      typeof e.page !== 'string' ||
      !Array.isArray(e.sources)
    ) {
      continue
    }
    const documentId =
      typeof e.documentId === 'string' && e.documentId.length > 0 ? e.documentId : undefined
    const maxValue =
      typeof e.maxValue === 'number' && Number.isFinite(e.maxValue) ? e.maxValue : undefined
    const repeatCount =
      typeof e.repeatCount === 'number' && Number.isFinite(e.repeatCount) && e.repeatCount >= 1
        ? Math.floor(e.repeatCount)
        : undefined
    entries.push({
      value: e.value,
      startTime: e.startTime,
      recordedAt: e.recordedAt,
      hadRecentInput: e.hadRecentInput,
      page: e.page,
      sources: e.sources.filter((s): s is string => typeof s === 'string'),
      ...(documentId != null ? { documentId } : {}),
      ...(maxValue != null ? { maxValue } : {}),
      ...(repeatCount != null ? { repeatCount } : {})
    })
  }
  const cumulativeDocumentId =
    typeof bag.cumulativeDocumentId === 'string' && bag.cumulativeDocumentId.length > 0
      ? bag.cumulativeDocumentId
      : undefined
  return {
    entries,
    cumulativeScore: bag.cumulativeScore,
    ...(cumulativeDocumentId != null ? { cumulativeDocumentId } : {})
  }
}

/** 读取会话累计；无 chrome.storage 时返回空态 */
export async function readClsProbeConsoleState(): Promise<ClsProbeConsoleState> {
  const chromeApi = (globalThis as { chrome?: typeof chrome }).chrome
  if (!chromeApi?.storage?.session?.get) {
    return emptyState()
  }
  const bag = await chromeApi.storage.session.get(CLS_PROBE_STORAGE_KEY)
  return parseState(bag[CLS_PROBE_STORAGE_KEY])
}

/** 清零会话 CLS 探针 */
export async function clearClsProbeConsoleState(): Promise<ClsProbeConsoleState> {
  const chromeApi = (globalThis as { chrome?: typeof chrome }).chrome
  if (chromeApi?.storage?.session?.remove) {
    await chromeApi.storage.session.remove(CLS_PROBE_STORAGE_KEY)
  }
  return emptyState()
}
