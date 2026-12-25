/**
 * DEV：最近一次 Recall 的 bridge/content 佐证判定快照。
 * 写入 chrome.storage.session（SW 与 Probe Console 跨上下文可读）；无 chrome 时回落内存。
 * 仅 import.meta.env.DEV 写入；可含词集与标题，**禁止** clue / URL / note / 账号。
 */

import type {
  BridgeCorroborationItemsSource,
  BridgeCorroborationObsSnapshot,
  BridgeCorroborationPoolSourceCounts,
  BridgeCorroborationSemanticCosSummary,
  BridgeCorroborationSemanticCosTable,
  HybridQueryEmbedErrorInfo,
  HybridQueryEmbedNullDetail,
  HybridRecallAbortReason
} from '@/core/recall/bridge-corroboration-obs'
import {
  HYBRID_QUERY_EMBED_NULL_DETAILS,
  HYBRID_RECALL_ABORT_REASONS
} from '@/core/recall/bridge-corroboration-obs'
import {
  readChromeStorageSession,
  writeChromeStorageSession
} from '@/infrastructure/storage/chrome-storage-session'

/** chrome.storage.session 键（DEV 观测；非遥测环）。 */
export const BRIDGE_CORROBORATION_DEV_DECISION_KEY = 'yiveno.dev.lastBridgeCorroborationDecision'

/** DEV：佐证判定环（最近 100 条；与 last 键同步写入最新项）。 */
export const BRIDGE_CORROBORATION_DEV_DECISION_RING_KEY =
  'yiveno.dev.bridgeCorroborationDecisionRing'

const BRIDGE_CORROBORATION_DEV_DECISION_RING_MAX = 100

/** 最近一次佐证判定（本机可读词集；禁止 clue）。 */
export type BridgeCorroborationDevDecision = BridgeCorroborationObsSnapshot & {
  at: string
}

export type BridgeCorroborationDevDecisionPatch = BridgeCorroborationObsSnapshot & {
  /** 缺省刷新为 now */
  at?: string
  /**
   * 关键词降级写入时为 true：保留同轮 hybrid 观测字段（cos 表/原因/摘要），
   * 不整键抹掉；hybrid 早退/成功路径用默认 replace。
   */
  mergeHybridObservation?: boolean
}

/** 测试 / 无 chrome 时的内存回落。 */
let memoryDecision: BridgeCorroborationDevDecision | null = null
let memoryDecisionRing: BridgeCorroborationDevDecision[] = []

function isDevBuild(): boolean {
  return Boolean(import.meta.env.DEV)
}

function isChromeSessionAvailable(): boolean {
  try {
    return Boolean(chrome.storage.session)
  } catch {
    return false
  }
}

function parsePoolSourceCounts(raw: unknown): BridgeCorroborationPoolSourceCounts | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined
  }
  const bag = raw as Record<string, unknown>
  const keys = [
    'keywordBookmarkCount',
    'keywordExcerptCount',
    'semanticBookmarkCount',
    'semanticExcerptCount',
    'otherBookmarkCount',
    'otherExcerptCount'
  ] as const
  for (const key of keys) {
    if (typeof bag[key] !== 'number' || !Number.isFinite(bag[key])) {
      return undefined
    }
  }
  return {
    keywordBookmarkCount: bag.keywordBookmarkCount as number,
    keywordExcerptCount: bag.keywordExcerptCount as number,
    semanticBookmarkCount: bag.semanticBookmarkCount as number,
    semanticExcerptCount: bag.semanticExcerptCount as number,
    otherBookmarkCount: bag.otherBookmarkCount as number,
    otherExcerptCount: bag.otherExcerptCount as number
  }
}

function parseItemsSource(raw: unknown): BridgeCorroborationItemsSource | undefined {
  if (raw === 'inverted' || raw === 'scan' || raw === 'unknown') {
    return raw
  }
  return undefined
}

function parseSemanticCosTable(raw: unknown): BridgeCorroborationSemanticCosTable | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined
  }
  const bag = raw as Record<string, unknown>
  if (
    !Array.isArray(bag.rows) ||
    typeof bag.truncated !== 'number' ||
    !Number.isFinite(bag.truncated)
  ) {
    return undefined
  }
  const rows: BridgeCorroborationSemanticCosTable['rows'] = []
  for (const row of bag.rows) {
    if (!row || typeof row !== 'object') {
      continue
    }
    const cell = row as Record<string, unknown>
    if (
      typeof cell.title !== 'string' ||
      typeof cell.cosine !== 'number' ||
      !Number.isFinite(cell.cosine) ||
      typeof cell.inSemanticPool !== 'boolean'
    ) {
      continue
    }
    rows.push({
      title: cell.title,
      cosine: cell.cosine,
      inSemanticPool: cell.inSemanticPool
    })
  }
  return { rows, truncated: bag.truncated }
}

function parseHybridAbortReason(raw: unknown): HybridRecallAbortReason | undefined {
  return typeof raw === 'string' && HYBRID_RECALL_ABORT_REASONS.has(raw as HybridRecallAbortReason)
    ? (raw as HybridRecallAbortReason)
    : undefined
}

function parseQueryEmbedDetail(raw: unknown): HybridQueryEmbedNullDetail | undefined {
  return typeof raw === 'string' &&
    HYBRID_QUERY_EMBED_NULL_DETAILS.has(raw as HybridQueryEmbedNullDetail)
    ? (raw as HybridQueryEmbedNullDetail)
    : undefined
}

/** 解析 embed_error 子信息；至少一项可判别字段才保留。 */
function parseQueryEmbedError(raw: unknown): HybridQueryEmbedErrorInfo | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined
  }
  const bag = raw as Record<string, unknown>
  const out: HybridQueryEmbedErrorInfo = {}
  if (typeof bag.failureKind === 'string' && bag.failureKind.trim()) {
    out.failureKind = bag.failureKind.trim()
  }
  if (typeof bag.status === 'number' && Number.isFinite(bag.status)) {
    out.status = bag.status
  }
  if (typeof bag.code === 'string' && bag.code.trim()) {
    out.code = bag.code.trim()
  }
  if (typeof bag.cause === 'string' && bag.cause.trim()) {
    out.cause = bag.cause.trim()
  }
  if (
    out.failureKind === undefined &&
    out.status === undefined &&
    out.code === undefined &&
    out.cause === undefined
  ) {
    return undefined
  }
  return out
}

function parseSemanticCosSummary(raw: unknown): BridgeCorroborationSemanticCosSummary | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined
  }
  const bag = raw as Record<string, unknown>
  if (
    typeof bag.maxCosine !== 'number' ||
    !Number.isFinite(bag.maxCosine) ||
    typeof bag.aboveMinCount !== 'number' ||
    !Number.isFinite(bag.aboveMinCount) ||
    typeof bag.embeddedPoolSize !== 'number' ||
    !Number.isFinite(bag.embeddedPoolSize) ||
    typeof bag.minSimilarity !== 'number' ||
    !Number.isFinite(bag.minSimilarity)
  ) {
    return undefined
  }
  return {
    maxCosine: bag.maxCosine,
    aboveMinCount: bag.aboveMinCount,
    embeddedPoolSize: bag.embeddedPoolSize,
    minSimilarity: bag.minSimilarity
  }
}

function parseNonNegInt(raw: unknown): number | undefined {
  return typeof raw === 'number' && Number.isFinite(raw) && raw >= 0 ? raw : undefined
}

function parseStringArray(raw: unknown): string[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined
  }
  return raw.filter((t): t is string => typeof t === 'string')
}

function parseCandidate(raw: unknown): BridgeCorroborationDevDecision['candidates'][number] | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const bag = raw as Record<string, unknown>
  if (
    typeof bag.title !== 'string' ||
    typeof bag.contentHitCount !== 'number' ||
    typeof bag.bridgeHitCount !== 'number' ||
    typeof bag.strongSemantic !== 'boolean' ||
    typeof bag.corroborated !== 'boolean' ||
    (bag.deliveryPath !== 'corroborated' &&
      bag.deliveryPath !== 'pure-semantic' &&
      bag.deliveryPath !== 'none')
  ) {
    return null
  }
  const cosine =
    bag.cosine === null
      ? null
      : typeof bag.cosine === 'number' && Number.isFinite(bag.cosine)
        ? bag.cosine
        : null
  return {
    title: bag.title,
    contentHitCount: bag.contentHitCount,
    bridgeHitCount: bag.bridgeHitCount,
    strongSemantic: bag.strongSemantic,
    corroborated: bag.corroborated,
    deliveryPath: bag.deliveryPath,
    cosine
  }
}

const decisionSchema = {
  safeParse(
    raw: unknown
  ):
    | { success: true; data: BridgeCorroborationDevDecision }
    | { success: false; error: { issues: unknown[] } } {
    if (!raw || typeof raw !== 'object') {
      return { success: false, error: { issues: ['not_object'] } }
    }
    const bag = raw as Record<string, unknown>
    // 硬拒：任何含查询原文 / URL / note / 账号的键都不入库
    if (
      'clue' in bag ||
      'query' in bag ||
      'effectiveRaw' in bag ||
      'url' in bag ||
      'note' in bag ||
      'accountId' in bag
    ) {
      return { success: false, error: { issues: ['forbidden_field'] } }
    }
    if (typeof bag.at !== 'string') {
      return { success: false, error: { issues: ['at'] } }
    }
    if (!Array.isArray(bag.contentTerms) || !Array.isArray(bag.bridgeTerms)) {
      return { success: false, error: { issues: ['terms'] } }
    }
    if (!Array.isArray(bag.candidates)) {
      return { success: false, error: { issues: ['candidates'] } }
    }
    const contentTerms = bag.contentTerms.filter((t): t is string => typeof t === 'string')
    const bridgeTerms = bag.bridgeTerms.filter((t): t is string => typeof t === 'string')
    const candidates: BridgeCorroborationDevDecision['candidates'] = []
    for (const row of bag.candidates) {
      const parsed = parseCandidate(row)
      if (parsed) {
        candidates.push(parsed)
      }
    }
    const poolSourceCounts = parsePoolSourceCounts(bag.poolSourceCounts)
    const itemsSource = parseItemsSource(bag.itemsSource)
    const itemsTotal = parseNonNegInt(bag.itemsTotal)
    const itemsBookmarkCount = parseNonNegInt(bag.itemsBookmarkCount)
    const itemsExcerptCount = parseNonNegInt(bag.itemsExcerptCount)
    const itemsBookmarkTitles = parseStringArray(bag.itemsBookmarkTitles)
    const itemsBookmarkTitlesTruncated = parseNonNegInt(bag.itemsBookmarkTitlesTruncated)
    const semanticCosTable = parseSemanticCosTable(bag.semanticCosTable)
    const hybridAbortReason = parseHybridAbortReason(bag.hybridAbortReason)
    const queryEmbedDetail = parseQueryEmbedDetail(bag.queryEmbedDetail)
    const queryEmbedError = parseQueryEmbedError(bag.queryEmbedError)
    const semanticCosSummary = parseSemanticCosSummary(bag.semanticCosSummary)
    return {
      success: true,
      data: {
        at: bag.at,
        contentTerms,
        bridgeTerms,
        candidates,
        ...(poolSourceCounts ? { poolSourceCounts } : {}),
        ...(itemsSource ? { itemsSource } : {}),
        ...(itemsTotal !== undefined ? { itemsTotal } : {}),
        ...(itemsBookmarkCount !== undefined ? { itemsBookmarkCount } : {}),
        ...(itemsExcerptCount !== undefined ? { itemsExcerptCount } : {}),
        ...(itemsBookmarkTitles ? { itemsBookmarkTitles } : {}),
        ...(itemsBookmarkTitlesTruncated !== undefined ? { itemsBookmarkTitlesTruncated } : {}),
        ...(semanticCosTable ? { semanticCosTable } : {}),
        ...(hybridAbortReason ? { hybridAbortReason } : {}),
        ...(queryEmbedDetail ? { queryEmbedDetail } : {}),
        ...(queryEmbedError ? { queryEmbedError } : {}),
        ...(semanticCosSummary ? { semanticCosSummary } : {})
      }
    }
  }
}

/** 写入最近一次佐证判定（DEV only；生产 no-op）。 */
export async function recordBridgeCorroborationDevDecision(
  patch: BridgeCorroborationDevDecisionPatch
): Promise<BridgeCorroborationDevDecision | null> {
  if (!isDevBuild()) {
    return null
  }
  const asRecord = patch as unknown as Record<string, unknown>
  if (
    'clue' in asRecord ||
    'query' in asRecord ||
    'url' in asRecord ||
    'note' in asRecord ||
    'accountId' in asRecord
  ) {
    return memoryDecision
  }
  const prev = memoryDecision
  const mergeHybrid = patch.mergeHybridObservation === true
  const semanticCosTable =
    patch.semanticCosTable ?? (mergeHybrid ? prev?.semanticCosTable : undefined)
  const hybridAbortReason =
    patch.hybridAbortReason ?? (mergeHybrid ? prev?.hybridAbortReason : undefined)
  const queryEmbedDetail =
    patch.queryEmbedDetail ?? (mergeHybrid ? prev?.queryEmbedDetail : undefined)
  const queryEmbedError = patch.queryEmbedError ?? (mergeHybrid ? prev?.queryEmbedError : undefined)
  const semanticCosSummary =
    patch.semanticCosSummary ?? (mergeHybrid ? prev?.semanticCosSummary : undefined)
  const next: BridgeCorroborationDevDecision = {
    at: patch.at ?? new Date().toISOString(),
    contentTerms: [...patch.contentTerms],
    bridgeTerms: [...patch.bridgeTerms],
    candidates: patch.candidates.map(row => ({ ...row })),
    ...(patch.poolSourceCounts ? { poolSourceCounts: { ...patch.poolSourceCounts } } : {}),
    ...(patch.itemsSource ? { itemsSource: patch.itemsSource } : {}),
    ...(typeof patch.itemsTotal === 'number' ? { itemsTotal: patch.itemsTotal } : {}),
    ...(typeof patch.itemsBookmarkCount === 'number'
      ? { itemsBookmarkCount: patch.itemsBookmarkCount }
      : {}),
    ...(typeof patch.itemsExcerptCount === 'number'
      ? { itemsExcerptCount: patch.itemsExcerptCount }
      : {}),
    ...(patch.itemsBookmarkTitles ? { itemsBookmarkTitles: [...patch.itemsBookmarkTitles] } : {}),
    ...(typeof patch.itemsBookmarkTitlesTruncated === 'number'
      ? { itemsBookmarkTitlesTruncated: patch.itemsBookmarkTitlesTruncated }
      : {}),
    ...(semanticCosTable
      ? {
          semanticCosTable: {
            rows: semanticCosTable.rows.map(row => ({ ...row })),
            truncated: semanticCosTable.truncated
          }
        }
      : {}),
    ...(hybridAbortReason ? { hybridAbortReason } : {}),
    ...(queryEmbedDetail ? { queryEmbedDetail } : {}),
    ...(queryEmbedError ? { queryEmbedError: { ...queryEmbedError } } : {}),
    ...(semanticCosSummary ? { semanticCosSummary: { ...semanticCosSummary } } : {})
  }
  memoryDecision = next
  memoryDecisionRing = [...memoryDecisionRing, next].slice(
    -BRIDGE_CORROBORATION_DEV_DECISION_RING_MAX
  )
  if (isChromeSessionAvailable()) {
    try {
      await writeChromeStorageSession(BRIDGE_CORROBORATION_DEV_DECISION_KEY, next)
      await writeChromeStorageSession(
        BRIDGE_CORROBORATION_DEV_DECISION_RING_KEY,
        memoryDecisionRing
      )
    } catch {
      // session 不可用：保留内存
    }
  }
  return next
}

/** 读最近一次判定（DEV；生产恒 null）。 */
export async function getLastBridgeCorroborationDevDecision(): Promise<BridgeCorroborationDevDecision | null> {
  if (!isDevBuild()) {
    return null
  }
  if (isChromeSessionAvailable()) {
    try {
      const fromSession = await readChromeStorageSession(
        BRIDGE_CORROBORATION_DEV_DECISION_KEY,
        decisionSchema
      )
      if (fromSession) {
        memoryDecision = fromSession
        return fromSession
      }
    } catch {
      // fall through
    }
  }
  return memoryDecision
}

/** 测试用：清空内存与（若可用）session。 */
export async function resetBridgeCorroborationDevDecisionForTests(): Promise<void> {
  memoryDecision = null
  memoryDecisionRing = []
  if (isChromeSessionAvailable()) {
    try {
      await chrome.storage.session.remove(BRIDGE_CORROBORATION_DEV_DECISION_KEY)
      await chrome.storage.session.remove(BRIDGE_CORROBORATION_DEV_DECISION_RING_KEY)
    } catch {
      // ignore
    }
  }
}

/** DEV：读佐证判定环（最旧→最新；生产恒 []）。 */
export async function getBridgeCorroborationDevDecisionRing(): Promise<
  BridgeCorroborationDevDecision[]
> {
  if (!isDevBuild()) {
    return []
  }
  if (isChromeSessionAvailable()) {
    try {
      const fromSession = await readChromeStorageSession(
        BRIDGE_CORROBORATION_DEV_DECISION_RING_KEY,
        {
          safeParse(raw: unknown) {
            if (!Array.isArray(raw)) {
              return { success: false as const, error: { issues: ['not_array'] } }
            }
            const ring: BridgeCorroborationDevDecision[] = []
            for (const row of raw) {
              const parsed = decisionSchema.safeParse(row)
              if (parsed.success) {
                ring.push(parsed.data)
              }
            }
            return { success: true as const, data: ring }
          }
        }
      )
      if (fromSession) {
        memoryDecisionRing = fromSession
        return fromSession
      }
    } catch {
      // fall through
    }
  }
  return [...memoryDecisionRing]
}
