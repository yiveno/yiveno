/**
 * Probe Console → 读最近一次 bridge/content 佐证判定（chrome.storage.session）。
 * 与 extension `bridge-corroboration-dev-decision-store` 键名对齐；本包不依赖 extension 源码。
 */

export const BRIDGE_CORROBORATION_STORAGE_KEY = 'yiveno.dev.lastBridgeCorroborationDecision'

export type BridgeCorroborationDeliveryPath = 'corroborated' | 'pure-semantic' | 'none'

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
}

function emptyState(): BridgeCorroborationConsoleState {
  return { at: null, contentTerms: [], bridgeTerms: [], candidates: [] }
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
  return {
    at: typeof bag.at === 'string' ? bag.at : null,
    contentTerms: bag.contentTerms.filter((t): t is string => typeof t === 'string'),
    bridgeTerms: bag.bridgeTerms.filter((t): t is string => typeof t === 'string'),
    candidates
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
