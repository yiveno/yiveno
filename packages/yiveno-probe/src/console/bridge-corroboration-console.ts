/**
 * Probe Console → 读最近一次 bridge/content 佐证判定（chrome.storage.session）。
 * 与 extension `bridge-corroboration-dev-decision-store` 键名对齐；本包不依赖 extension 源码。
 */

export const BRIDGE_CORROBORATION_STORAGE_KEY = 'yiveno.dev.lastBridgeCorroborationDecision'

/** 与 extension `BRIDGE_CORROBORATION_DEV_DECISION_RING_KEY` 对齐 */
export const BRIDGE_CORROBORATION_RING_STORAGE_KEY = 'yiveno.dev.bridgeCorroborationDecisionRing'

export type BridgeCorroborationDeliveryPath = 'corroborated' | 'pure-semantic' | 'none'

/** 候选池按来源 × 条目类型的聚合计数（与 extension DEV store 字段对齐） */
export type BridgeCorroborationPoolSourceCounts = {
  keywordBookmarkCount: number
  keywordExcerptCount: number
  semanticBookmarkCount: number
  semanticExcerptCount: number
  otherBookmarkCount: number
  otherExcerptCount: number
}

/** 候选 items 来源（与 extension DEV store 对齐） */
export type BridgeCorroborationItemsSource = 'inverted' | 'scan' | 'unknown'

export type BridgeCorroborationSemanticCosRow = {
  title: string
  cosine: number
  inSemanticPool: boolean
}

export type BridgeCorroborationSemanticCosTable = {
  rows: BridgeCorroborationSemanticCosRow[]
  truncated: number
}

/** Hybrid 早退原因（与 extension 闭集对齐） */
export type HybridRecallAbortReason =
  | 'no_token'
  | 'no_embedded'
  | 'query_embed_null'
  | 'pool_empty'
  | 'soft_pool_empty'
  | 'delivery_hard_empty'
  | 'type_hard_gate_empty'
  | 'unknown'

export type HybridQueryEmbedNullDetail =
  'offline' | 'circuit_open' | 'empty_vector' | 'embed_error' | 'request_null'

export type BridgeCorroborationSemanticCosSummary = {
  maxCosine: number
  aboveMinCount: number
  embeddedPoolSize: number
  minSimilarity: number
}

const HYBRID_ABORT_REASONS: ReadonlySet<string> = new Set([
  'no_token',
  'no_embedded',
  'query_embed_null',
  'pool_empty',
  'soft_pool_empty',
  'delivery_hard_empty',
  'type_hard_gate_empty',
  'unknown'
])

export type BridgeCorroborationCandidateView = {
  title: string
  contentHitCount: number
  bridgeHitCount: number
  strongSemantic: boolean
  corroborated: boolean
  deliveryPath: BridgeCorroborationDeliveryPath
  cosine: number | null
  gateOutcome?: string
  strongGateOutcome?: string
  lowCosGateOutcome?: string | null
}

export type BridgeCorroborationConsoleState = {
  at: string | null
  contentTerms: string[]
  bridgeTerms: string[]
  candidates: BridgeCorroborationCandidateView[]
  /** 有则渲染；缺省不展示恒在空槽 */
  poolSourceCounts?: BridgeCorroborationPoolSourceCounts
  itemsSource?: BridgeCorroborationItemsSource
  itemsTotal?: number
  itemsBookmarkCount?: number
  itemsExcerptCount?: number
  itemsBookmarkTitles?: string[]
  itemsBookmarkTitlesTruncated?: number
  semanticCosTable?: BridgeCorroborationSemanticCosTable
  hybridAbortReason?: HybridRecallAbortReason
  queryEmbedDetail?: HybridQueryEmbedNullDetail
  semanticCosSummary?: BridgeCorroborationSemanticCosSummary
  nDoc?: number
  distinctiveTotalCount?: number
  absentDistinctiveCount?: number
  allDistinctiveAbsent?: boolean
  minContentHits?: number
  finalOutcome?: string
  clueEmbeddingText?: string
}

/** 环只读态（最近→最旧由调用方反转展示亦可） */
export type BridgeCorroborationRingConsoleState = {
  entries: BridgeCorroborationConsoleState[]
}

function emptyState(): BridgeCorroborationConsoleState {
  return { at: null, contentTerms: [], bridgeTerms: [], candidates: [] }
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
  const rows: BridgeCorroborationSemanticCosRow[] = []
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
  return typeof raw === 'string' && HYBRID_ABORT_REASONS.has(raw)
    ? (raw as HybridRecallAbortReason)
    : undefined
}

function parseQueryEmbedDetail(raw: unknown): HybridQueryEmbedNullDetail | undefined {
  if (
    raw === 'offline' ||
    raw === 'circuit_open' ||
    raw === 'empty_vector' ||
    raw === 'embed_error' ||
    raw === 'request_null'
  ) {
    return raw
  }
  return undefined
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

function parseCandidate(raw: unknown): BridgeCorroborationCandidateView | null {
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
  const gateOutcome = typeof bag.gateOutcome === 'string' ? bag.gateOutcome : undefined
  const strongGateOutcome =
    typeof bag.strongGateOutcome === 'string' ? bag.strongGateOutcome : undefined
  const lowCosGateOutcome =
    bag.lowCosGateOutcome === null
      ? null
      : typeof bag.lowCosGateOutcome === 'string'
        ? bag.lowCosGateOutcome
        : undefined
  return {
    title: bag.title,
    contentHitCount: bag.contentHitCount,
    bridgeHitCount: bag.bridgeHitCount,
    strongSemantic: bag.strongSemantic,
    corroborated: bag.corroborated,
    deliveryPath: bag.deliveryPath,
    cosine,
    ...(gateOutcome ? { gateOutcome } : {}),
    ...(strongGateOutcome ? { strongGateOutcome } : {}),
    ...(lowCosGateOutcome !== undefined ? { lowCosGateOutcome } : {})
  }
}

function parseState(raw: unknown): BridgeCorroborationConsoleState {
  if (!raw || typeof raw !== 'object') {
    return emptyState()
  }
  const bag = raw as Record<string, unknown>
  if ('clue' in bag || 'query' in bag || 'url' in bag) {
    return emptyState()
  }
  if (!Array.isArray(bag.contentTerms) || !Array.isArray(bag.bridgeTerms)) {
    return emptyState()
  }
  if (!Array.isArray(bag.candidates)) {
    return emptyState()
  }
  const candidates: BridgeCorroborationCandidateView[] = []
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
  const semanticCosSummary = parseSemanticCosSummary(bag.semanticCosSummary)
  const nDoc = parseNonNegInt(bag.nDoc)
  const distinctiveTotalCount = parseNonNegInt(bag.distinctiveTotalCount)
  const absentDistinctiveCount = parseNonNegInt(bag.absentDistinctiveCount)
  const minContentHits = parseNonNegInt(bag.minContentHits)
  const allDistinctiveAbsent =
    typeof bag.allDistinctiveAbsent === 'boolean' ? bag.allDistinctiveAbsent : undefined
  const finalOutcome = typeof bag.finalOutcome === 'string' ? bag.finalOutcome : undefined
  const clueEmbeddingText =
    typeof bag.clueEmbeddingText === 'string' ? bag.clueEmbeddingText : undefined
  return {
    at: typeof bag.at === 'string' ? bag.at : null,
    contentTerms: bag.contentTerms.filter((t): t is string => typeof t === 'string'),
    bridgeTerms: bag.bridgeTerms.filter((t): t is string => typeof t === 'string'),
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
    ...(semanticCosSummary ? { semanticCosSummary } : {}),
    ...(nDoc !== undefined ? { nDoc } : {}),
    ...(distinctiveTotalCount !== undefined ? { distinctiveTotalCount } : {}),
    ...(absentDistinctiveCount !== undefined ? { absentDistinctiveCount } : {}),
    ...(allDistinctiveAbsent !== undefined ? { allDistinctiveAbsent } : {}),
    ...(minContentHits !== undefined ? { minContentHits } : {}),
    ...(finalOutcome ? { finalOutcome } : {}),
    ...(clueEmbeddingText ? { clueEmbeddingText } : {})
  }
}

/** 读取最近一次判定；无 chrome.storage 时返回空态 */
export async function readBridgeCorroborationConsoleState(): Promise<BridgeCorroborationConsoleState> {
  const chromeApi = (globalThis as { chrome?: typeof chrome }).chrome
  if (!chromeApi?.storage?.session?.get) {
    return emptyState()
  }
  const bag = await chromeApi.storage.session.get(BRIDGE_CORROBORATION_STORAGE_KEY)
  return parseState(bag[BRIDGE_CORROBORATION_STORAGE_KEY])
}

/** 读佐证判定环（最旧→最新；只读） */
export async function readBridgeCorroborationRingConsoleState(): Promise<BridgeCorroborationRingConsoleState> {
  const chromeApi = (globalThis as { chrome?: typeof chrome }).chrome
  if (!chromeApi?.storage?.session?.get) {
    return { entries: [] }
  }
  const bag = await chromeApi.storage.session.get(BRIDGE_CORROBORATION_RING_STORAGE_KEY)
  const raw = bag[BRIDGE_CORROBORATION_RING_STORAGE_KEY]
  if (!Array.isArray(raw)) {
    return { entries: [] }
  }
  const entries: BridgeCorroborationConsoleState[] = []
  for (const row of raw) {
    const parsed = parseState(row)
    if (parsed.at) {
      entries.push(parsed)
    }
  }
  return { entries }
}

/** 清空最近一次判定 */
export async function clearBridgeCorroborationConsoleState(): Promise<BridgeCorroborationConsoleState> {
  const chromeApi = (globalThis as { chrome?: typeof chrome }).chrome
  if (chromeApi?.storage?.session?.remove) {
    await chromeApi.storage.session.remove(BRIDGE_CORROBORATION_STORAGE_KEY)
  }
  return emptyState()
}
