/**
 * user-sim 可见包纯校验（无 Chrome / IndexedDB）。
 * 只接受 visible/memory-items.json 与 visible/behavior-stats.json；
 * 拒绝 ground-truth 形态对象进入可见导入路径。
 */

/** ground-truth.json 顶层键；任一出现即整批拒绝。 */
const GROUND_TRUTH_TOP_KEYS = [
  'queries',
  'itemTopics',
  'itemAspects',
  'portrait',
  'dreaming',
  'feedback',
  'behavior'
] as const

export type UserSimNormalizedClues = {
  title?: string
  textExcerpt?: string
  summary?: string
  keywords: string[]
  entities: string[]
  embedding?: number[]
  embeddingModel?: string
  embeddingDim?: number
  sourceUrl?: string
  domain?: string
  captureEntry?: string
  openCount: number
  lastOpenedAt?: string | null
  settledCount: number
  lastSettledAt?: string | null
  dismissCount: number
  lastDismissedAt?: string | null
  tags: string[]
  note?: string
}

export type UserSimNormalizedBookmarkPayload = {
  url: string
  title: string
  domain: string
  chromeCreatedAt?: string
}

export type UserSimNormalizedExcerptPayload = {
  sourceUrl: string
  pageTitle: string
  selectedText: string
  domain: string
  origin?: 'user' | 'auto_extract'
}

/** 白名单重建后的可见条目；`id` 为包内原 id（供 usersim: 映射），导入时再换新 id。 */
export type UserSimNormalizedMemoryItem =
  | {
      id: string
      type: 'bookmark'
      payload: UserSimNormalizedBookmarkPayload
      clues: UserSimNormalizedClues
      createdAt: string
      updatedAt: string
    }
  | {
      id: string
      type: 'text_excerpt'
      payload: UserSimNormalizedExcerptPayload
      clues: UserSimNormalizedClues
      createdAt: string
      updatedAt: string
    }

export type UserSimNormalizedBehaviorStat = {
  url: string
  domain: string
  visitCount: number
  totalDwellMs: number
  lastVisitTime: number
  updatedAt: string
}

export type NormalizeUserSimVisibleItemsResult = {
  items: UserSimNormalizedMemoryItem[]
  skippedDeleted: number
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function rejectGroundTruthShape(input: unknown): void {
  if (!isPlainObject(input)) {
    return
  }
  for (const key of GROUND_TRUTH_TOP_KEYS) {
    if (Object.prototype.hasOwnProperty.call(input, key)) {
      throw new Error(
        `疑似 ground-truth 形态（含键 ${key}），禁止导入可见层；请只选 visible/memory-items.json`
      )
    }
  }
}

function requireNonEmptyString(value: unknown, label: string, index: number): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`第 ${index} 条缺少必填字段 ${label}`)
  }
  return value
}

function requireIsoDatetime(value: unknown, label: string, index: number): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`第 ${index} 条缺少必填字段 ${label}`)
  }
  return value
}

function pickString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function pickStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return []
  }
  return value.filter((entry): entry is string => typeof entry === 'string')
}

function pickNumberArray(value: unknown): number[] | undefined {
  if (!Array.isArray(value)) {
    return undefined
  }
  if (
    !value.every((entry): entry is number => typeof entry === 'number' && Number.isFinite(entry))
  ) {
    return undefined
  }
  return value
}

function pickNonNegInt(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
    return Math.floor(value)
  }
  return fallback
}

function normalizeClues(raw: unknown): UserSimNormalizedClues {
  const source = isPlainObject(raw) ? raw : {}
  const clues: UserSimNormalizedClues = {
    keywords: pickStringArray(source.keywords),
    entities: pickStringArray(source.entities),
    tags: pickStringArray(source.tags),
    openCount: pickNonNegInt(source.openCount, 0),
    settledCount: pickNonNegInt(source.settledCount, 0),
    dismissCount: pickNonNegInt(source.dismissCount, 0)
  }

  const title = pickString(source.title)
  if (title !== undefined) {
    clues.title = title
  }
  const textExcerpt = pickString(source.textExcerpt)
  if (textExcerpt !== undefined) {
    clues.textExcerpt = textExcerpt
  }
  const summary = pickString(source.summary)
  if (summary !== undefined) {
    clues.summary = summary
  }
  const embedding = pickNumberArray(source.embedding)
  if (embedding !== undefined) {
    clues.embedding = embedding
  }
  const embeddingModel = pickString(source.embeddingModel)
  if (embeddingModel !== undefined) {
    clues.embeddingModel = embeddingModel
  }
  if (typeof source.embeddingDim === 'number' && Number.isFinite(source.embeddingDim)) {
    clues.embeddingDim = Math.floor(source.embeddingDim)
  }
  const sourceUrl = pickString(source.sourceUrl)
  if (sourceUrl !== undefined) {
    clues.sourceUrl = sourceUrl
  }
  const domain = pickString(source.domain)
  if (domain !== undefined) {
    clues.domain = domain
  }
  const captureEntry = pickString(source.captureEntry)
  if (captureEntry !== undefined) {
    clues.captureEntry = captureEntry
  }
  if (source.lastOpenedAt === null) {
    clues.lastOpenedAt = null
  } else {
    const lastOpenedAt = pickString(source.lastOpenedAt)
    if (lastOpenedAt !== undefined) {
      clues.lastOpenedAt = lastOpenedAt
    }
  }
  if (source.lastSettledAt === null) {
    clues.lastSettledAt = null
  } else {
    const lastSettledAt = pickString(source.lastSettledAt)
    if (lastSettledAt !== undefined) {
      clues.lastSettledAt = lastSettledAt
    }
  }
  if (source.lastDismissedAt === null) {
    clues.lastDismissedAt = null
  } else {
    const lastDismissedAt = pickString(source.lastDismissedAt)
    if (lastDismissedAt !== undefined) {
      clues.lastDismissedAt = lastDismissedAt
    }
  }
  const note = pickString(source.note)
  if (note !== undefined) {
    clues.note = note
  }

  return clues
}

function normalizeBookmarkPayload(raw: unknown, index: number): UserSimNormalizedBookmarkPayload {
  if (!isPlainObject(raw)) {
    throw new Error(`第 ${index} 条 bookmark payload 必须是对象`)
  }
  const payload: UserSimNormalizedBookmarkPayload = {
    url: requireNonEmptyString(raw.url, 'payload.url', index),
    title: requireNonEmptyString(raw.title, 'payload.title', index),
    domain: requireNonEmptyString(raw.domain, 'payload.domain', index)
  }
  const chromeCreatedAt = pickString(raw.chromeCreatedAt)
  if (chromeCreatedAt !== undefined) {
    payload.chromeCreatedAt = chromeCreatedAt
  }
  return payload
}

function normalizeExcerptPayload(raw: unknown, index: number): UserSimNormalizedExcerptPayload {
  if (!isPlainObject(raw)) {
    throw new Error(`第 ${index} 条 text_excerpt payload 必须是对象`)
  }
  const payload: UserSimNormalizedExcerptPayload = {
    sourceUrl: requireNonEmptyString(raw.sourceUrl, 'payload.sourceUrl', index),
    pageTitle: requireNonEmptyString(raw.pageTitle, 'payload.pageTitle', index),
    selectedText: requireNonEmptyString(raw.selectedText, 'payload.selectedText', index),
    domain: requireNonEmptyString(raw.domain, 'payload.domain', index)
  }
  if (raw.origin === 'user' || raw.origin === 'auto_extract') {
    payload.origin = raw.origin
  }
  return payload
}

/**
 * 校验并白名单重建 visible/memory-items.json。
 * - 顶层疑似 ground-truth 对象 → 整批拒绝
 * - deletedAt 非空 → 跳过并计数
 * - 原 id 重复 / 缺必填 → 整批拒绝
 */
export function normalizeUserSimVisibleItems(input: unknown): NormalizeUserSimVisibleItemsResult {
  rejectGroundTruthShape(input)

  if (!Array.isArray(input)) {
    throw new Error('memory-items 必须是数组')
  }

  const seenIds = new Set<string>()
  const items: UserSimNormalizedMemoryItem[] = []
  let skippedDeleted = 0

  for (let index = 0; index < input.length; index += 1) {
    const row = input[index]
    if (!isPlainObject(row)) {
      throw new Error(`第 ${index} 条必须是对象`)
    }

    if (row.deletedAt != null && row.deletedAt !== '') {
      skippedDeleted += 1
      continue
    }

    const id = requireNonEmptyString(row.id, 'id', index)
    if (seenIds.has(id)) {
      throw new Error(`原 id 重复：${id}（第 ${index} 条）`)
    }
    seenIds.add(id)

    const createdAt = requireIsoDatetime(row.createdAt, 'createdAt', index)
    const updatedAt = requireIsoDatetime(row.updatedAt, 'updatedAt', index)
    const clues = normalizeClues(row.clues)

    if (row.type === 'bookmark') {
      items.push({
        id,
        type: 'bookmark',
        payload: normalizeBookmarkPayload(row.payload, index),
        clues,
        createdAt,
        updatedAt
      })
      continue
    }

    if (row.type === 'text_excerpt') {
      items.push({
        id,
        type: 'text_excerpt',
        payload: normalizeExcerptPayload(row.payload, index),
        clues,
        createdAt,
        updatedAt
      })
      continue
    }

    throw new Error(`第 ${index} 条 type 必须为 bookmark 或 text_excerpt`)
  }

  return { items, skippedDeleted }
}

/**
 * 校验并白名单重建 visible/behavior-stats.json。
 * 剥离 ownerId 等非白名单字段；导入时由 SW 重映射 ownerId。
 */
export function normalizeUserSimBehaviorStats(input: unknown): UserSimNormalizedBehaviorStat[] {
  rejectGroundTruthShape(input)

  if (!Array.isArray(input)) {
    throw new Error('behavior-stats 必须是数组')
  }

  return input.map((row, index) => {
    if (!isPlainObject(row)) {
      throw new Error(`behavior-stats 第 ${index} 条必须是对象`)
    }
    const url = requireNonEmptyString(row.url, 'url', index)
    const domain = requireNonEmptyString(row.domain, 'domain', index)
    if (typeof row.visitCount !== 'number' || !Number.isFinite(row.visitCount)) {
      throw new Error(`behavior-stats 第 ${index} 条缺少 visitCount`)
    }
    if (typeof row.totalDwellMs !== 'number' || !Number.isFinite(row.totalDwellMs)) {
      throw new Error(`behavior-stats 第 ${index} 条缺少 totalDwellMs`)
    }
    if (typeof row.lastVisitTime !== 'number' || !Number.isFinite(row.lastVisitTime)) {
      throw new Error(`behavior-stats 第 ${index} 条缺少 lastVisitTime`)
    }
    const updatedAt = requireIsoDatetime(row.updatedAt, 'updatedAt', index)
    return {
      url,
      domain,
      visitCount: Math.floor(row.visitCount),
      totalDwellMs: Math.floor(row.totalDwellMs),
      lastVisitTime: Math.floor(row.lastVisitTime),
      updatedAt
    }
  })
}
