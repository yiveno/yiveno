/**
 * Probe Console → 读/清扩展页 CLS 探针会话态（chrome.storage.session）。
 * 与 extension `cls-probe-aggregate` 键名对齐；本包不依赖 extension 源码。
 */

export const CLS_PROBE_STORAGE_KEY = 'yiveno.dev.clsProbe.v1'

export type ClsProbeConsoleEntry = {
  value: number
  startTime: number
  recordedAt: number
  hadRecentInput: boolean
  sources: string[]
  page: string
}

export type ClsProbeConsoleState = {
  entries: ClsProbeConsoleEntry[]
  cumulativeScore: number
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
    entries.push({
      value: e.value,
      startTime: e.startTime,
      recordedAt: e.recordedAt,
      hadRecentInput: e.hadRecentInput,
      page: e.page,
      sources: e.sources.filter((s): s is string => typeof s === 'string')
    })
  }
  return { entries, cumulativeScore: bag.cumulativeScore }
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
