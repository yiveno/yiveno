/**
 * Probe Console → 读最近一次 bridge/content 佐证判定（chrome.storage.session）。
 * 与 extension `bridge-corroboration-dev-decision-store` 键名对齐；本包不依赖 extension 源码。
 */

export const BRIDGE_CORROBORATION_STORAGE_KEY = 'yiveno.dev.lastBridgeCorroborationDecision'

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

export type BridgeCorroborationCandidateView = {
  title: string
  contentHitCount: number
  bridgeHitCount: number
  strongSemantic: boolean
  corroborated: boolean
  deliveryPath: BridgeCorroborationDeliveryPath
  cosine: number | null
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
    ...(semanticCosTable ? { semanticCosTable } : {})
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

/** 清空最近一次判定 */
export async function clearBridgeCorroborationConsoleState(): Promise<BridgeCorroborationConsoleState> {
  const chromeApi = (globalThis as { chrome?: typeof chrome }).chrome
  if (chromeApi?.storage?.session?.remove) {
    await chromeApi.storage.session.remove(BRIDGE_CORROBORATION_STORAGE_KEY)
  }
  return emptyState()
}
