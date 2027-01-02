/**
 * Vault 批量选中（all-matching）执行端：按筛选描述符 + 排除集 + 快照水位扫 IDB。
 * 供计数 / 分块删除 / 导出解析 ID；与 UI 全选零物化对称。
 */

import { searchVaultByOmniboxKeyword } from '@/application/vault/vault-keyword-search'
import { listSelectableExcerptIds } from '@/application/vault/vault-union-page-service'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { VaultUnionKey } from '@/core/memory/vault-union-cursor-merge'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { getMemoryVaultRevision } from '@/infrastructure/storage/memory-vault-revision-storage'

/** 与 UI / wire 对齐的筛选描述符。 */
export type VaultBatchScanFilter = {
  filter: 'all' | 'text_excerpt'
  query: string
  sort: 'newest' | 'oldest'
}

export type VaultBatchScanSnapshot = {
  vaultRevision: number
  capturedAt: string
}

export type VaultBatchScanSelection = {
  filter: VaultBatchScanFilter
  excludedIds: readonly string[]
  snapshot: VaultBatchScanSnapshot
}

export const VAULT_BATCH_SCAN_DEFAULT_CHUNK = 200 as const

function itemStamp(item: {
  savedAt?: string | undefined
  createdAt?: string | undefined
}): string | null {
  return item.savedAt ?? item.createdAt ?? null
}

export function isItemWithinVaultBatchSnapshot(
  item: { savedAt?: string | undefined; createdAt?: string | undefined },
  snapshot: VaultBatchScanSnapshot
): boolean {
  const stamp = itemStamp(item)
  if (!stamp) {
    return false
  }
  return stamp <= snapshot.capturedAt
}

/** 执行前校验：当前 revision 不得小于快照（时钟回拨 / 库损坏时拒绝）。 */
export async function assertVaultBatchSnapshotRevision(
  snapshot: VaultBatchScanSnapshot
): Promise<{ ok: true; currentRevision: number } | { ok: false; reason: 'revision_behind' }> {
  const currentRevision = await getMemoryVaultRevision()
  if (currentRevision < snapshot.vaultRevision) {
    return { ok: false, reason: 'revision_behind' }
  }
  return { ok: true, currentRevision }
}

function buildExcludeSet(excludedIds: readonly string[]): Set<string> {
  return new Set(excludedIds.filter(id => id.trim().length > 0))
}

/**
 * 浏览态：游标分页活跃摘录 ID，再按水位与排除集过滤。
 * 返回本页纳入选中的 id 与下一游标（基于底层游标，而非过滤后）。
 */
export async function listVaultBatchMatchingExcerptIdsPage(input: {
  selection: VaultBatchScanSelection
  cursor?: VaultUnionKey | null
  limit?: number
}): Promise<{
  ids: string[]
  nextCursor: VaultUnionKey | null
  hasMore: boolean
}> {
  const limit = input.limit ?? VAULT_BATCH_SCAN_DEFAULT_CHUNK
  const exclude = buildExcludeSet(input.selection.excludedIds)
  const page = await listSelectableExcerptIds({
    limit,
    cursor: input.cursor ?? null,
    sort: input.selection.filter.sort
  })

  // 轻量 ID 页无 savedAt 正文：用游标键上的 savedAt 做水位（LIST 游标即 savedAt+id）
  // 对无 cursor 的首批，需二次按 id 取 stamp 校验；为控 IPC，先用 page 顺序 + getMany 轻取。
  const candidates = page.ids.filter(id => !exclude.has(id))
  if (candidates.length === 0) {
    return {
      ids: [],
      nextCursor: page.nextCursor,
      hasMore: page.hasMore
    }
  }

  const items = await memoryItemRepository.getManyByIds(candidates)
  const byId = new Map(items.map(item => [item.id, item]))
  const ids: string[] = []
  for (const id of candidates) {
    const item = byId.get(id)
    if (!item || item.type !== 'text_excerpt') {
      continue
    }
    if (!isItemWithinVaultBatchSnapshot(item, input.selection.snapshot)) {
      continue
    }
    ids.push(id)
  }

  return {
    ids,
    nextCursor: page.nextCursor,
    hasMore: page.hasMore
  }
}

/**
 * 搜索态：重放 Omnibox 同口径检索，过滤摘录 + 水位 + 排除集后按 offset 切片。
 */
export async function listVaultBatchMatchingSearchIdsPage(input: {
  selection: VaultBatchScanSelection
  offset?: number
  limit?: number
}): Promise<{
  ids: string[]
  total: number
  nextOffset: number | null
  hasMore: boolean
}> {
  const query = input.selection.filter.query.trim()
  const offset = Math.max(0, input.offset ?? 0)
  const limit = input.limit ?? VAULT_BATCH_SCAN_DEFAULT_CHUNK
  const exclude = buildExcludeSet(input.selection.excludedIds)

  if (!query) {
    return { ids: [], total: 0, nextOffset: null, hasMore: false }
  }

  const type = input.selection.filter.filter === 'text_excerpt' ? 'text_excerpt' : undefined
  // 拉较宽窗口再本地过滤水位；搜索后端已是全集打分切片，这里 offset/limit 作用在过滤后序列。
  const ranked = await searchVaultByOmniboxKeyword({
    query,
    ...(type ? { type } : {}),
    // 取足量命中供过滤；上限对齐 SEARCH schema
    limit: 500,
    offset: 0,
    includeChromeBookmarkLeaves: false
  })

  const matched: string[] = []
  for (const item of ranked.items) {
    if (item.type !== 'text_excerpt') {
      continue
    }
    if (exclude.has(item.id)) {
      continue
    }
    if (!isItemWithinVaultBatchSnapshot(item, input.selection.snapshot)) {
      continue
    }
    matched.push(item.id)
  }

  // 搜索 total 可能大于本页 items；若首屏未覆盖全集，继续用分页拉齐过滤序列。
  let allMatched = matched
  if (ranked.total > ranked.items.length) {
    const acc: string[] = []
    let scanOffset = 0
    while (scanOffset < ranked.total) {
      const page = await searchVaultByOmniboxKeyword({
        query,
        ...(type ? { type } : {}),
        limit: 500,
        offset: scanOffset,
        includeChromeBookmarkLeaves: false
      })
      if (page.items.length === 0) {
        break
      }
      for (const item of page.items) {
        if (item.type !== 'text_excerpt') {
          continue
        }
        if (exclude.has(item.id)) {
          continue
        }
        if (!isItemWithinVaultBatchSnapshot(item, input.selection.snapshot)) {
          continue
        }
        acc.push(item.id)
      }
      scanOffset += page.items.length
      if (page.items.length < 500) {
        break
      }
    }
    allMatched = acc
  }

  const slice = allMatched.slice(offset, offset + limit)
  const nextOffset = offset + slice.length
  const hasMore = nextOffset < allMatched.length
  return {
    ids: slice,
    total: allMatched.length,
    nextOffset: hasMore ? nextOffset : null,
    hasMore
  }
}

/** 计数：浏览走游标累加；搜索走过滤后长度。 */
export async function countVaultBatchMatchingSelection(
  selection: VaultBatchScanSelection
): Promise<number> {
  const exclude = buildExcludeSet(selection.excludedIds)
  const query = selection.filter.query.trim()

  if (query) {
    const page = await listVaultBatchMatchingSearchIdsPage({
      selection,
      offset: 0,
      limit: 1
    })
    return page.total
  }

  let count = 0
  let cursor: VaultUnionKey | null = null
  while (true) {
    const page = await listVaultBatchMatchingExcerptIdsPage({
      selection,
      cursor,
      limit: 2000
    })
    count += page.ids.length
    if (!page.hasMore || !page.nextCursor) {
      break
    }
    cursor = page.nextCursor
  }
  // exclude 已在分页内扣除；此处再保险：若 exclude 含不在匹配集的 id，不影响 count
  void exclude
  return count
}

/**
 * 分块解析下一页纳入选中的 id。
 * - 浏览：keyset 游标（删改后仍前进，不依赖稳定 offset）
 * - 搜索只读（导出/解析）：可用 searchOffset 切片
 * - 搜索破坏性（分块删除）：必须 `destructiveSearchRescan=true` → **恒 offset 0 重扫**
 *   理由：删首块后活库过滤序列左移；若继续推进 offset 会跳过下一批（450 命中只删 250 的根因）。
 *   Omnibox 搜索无稳定删除游标，故选恒重扫而非游标化。
 */
export async function listNextVaultBatchSelectionIdChunk(input: {
  selection: VaultBatchScanSelection
  browseCursor?: VaultUnionKey | null
  searchOffset?: number
  limit?: number
  /** 搜索分块删除：忽略 searchOffset，恒从 0 取下一块剩余命中。 */
  destructiveSearchRescan?: boolean
}): Promise<{
  ids: string[]
  browseCursor: VaultUnionKey | null
  searchOffset: number | null
  hasMore: boolean
}> {
  const query = input.selection.filter.query.trim()
  const limit = input.limit ?? VAULT_BATCH_SCAN_DEFAULT_CHUNK
  if (query) {
    const offset = input.destructiveSearchRescan === true ? 0 : (input.searchOffset ?? 0)
    const page = await listVaultBatchMatchingSearchIdsPage({
      selection: input.selection,
      offset,
      limit
    })
    return {
      ids: page.ids,
      browseCursor: null,
      // 破坏性重扫：调用方下一轮仍应传 0；回 0 防误推进
      searchOffset: input.destructiveSearchRescan === true ? 0 : page.nextOffset,
      hasMore: page.hasMore
    }
  }
  const page = await listVaultBatchMatchingExcerptIdsPage({
    selection: input.selection,
    cursor: input.browseCursor ?? null,
    limit
  })
  return {
    ids: page.ids,
    browseCursor: page.nextCursor,
    searchOffset: null,
    hasMore: page.hasMore
  }
}

/** 解析 all-matching 下全部纳入选中的 id（导出/复制用；调用方须先做条数门禁）。 */
export async function resolveAllVaultBatchSelectionIds(
  selection: VaultBatchScanSelection,
  options: { maxIds?: number } = {}
): Promise<{ ids: string[]; truncated: boolean }> {
  const maxIds = options.maxIds ?? 100_000
  const ids: string[] = []
  let browseCursor: VaultUnionKey | null = null
  let searchOffset: number | null = 0
  let truncated = false

  while (ids.length < maxIds) {
    const remaining = maxIds - ids.length
    const page = await listNextVaultBatchSelectionIdChunk({
      selection,
      browseCursor,
      searchOffset: searchOffset ?? 0,
      limit: Math.min(VAULT_BATCH_SCAN_DEFAULT_CHUNK, remaining)
      // 只读解析：可安全推进 offset
    })
    ids.push(...page.ids)
    if (!page.hasMore) {
      break
    }
    browseCursor = page.browseCursor
    searchOffset = page.searchOffset
    if (ids.length >= maxIds) {
      truncated = true
      break
    }
  }

  return { ids, truncated }
}

/**
 * 搜索态破坏性分块迭代：恒 offset 0，直到无剩余命中。
 * 供回归测 / 删除编排复用（与 handler 同口径）。
 */
export async function collectVaultBatchSearchIdsByDestructiveRescan(
  selection: VaultBatchScanSelection,
  options: {
    limit?: number
    /** 每取一块后从活序列移除这些 id（模拟已软删）。 */
    afterChunk?: (ids: readonly string[]) => void | Promise<void>
  } = {}
): Promise<string[]> {
  const limit = options.limit ?? VAULT_BATCH_SCAN_DEFAULT_CHUNK
  const collected: string[] = []
  const seen = new Set<string>()
  while (true) {
    const page = await listNextVaultBatchSelectionIdChunk({
      selection,
      destructiveSearchRescan: true,
      limit
    })
    if (page.ids.length === 0) {
      break
    }
    for (const id of page.ids) {
      if (seen.has(id)) {
        throw new Error(`destructive_rescan_duplicate:${id}`)
      }
      seen.add(id)
      collected.push(id)
    }
    await options.afterChunk?.(page.ids)
    if (!page.hasMore) {
      break
    }
  }
  return collected
}

/** 供测试：判断 MemoryItem 是否计入 all-matching。 */
export function memoryItemMatchesVaultBatchSelection(
  item: MemoryItem,
  selection: VaultBatchScanSelection
): boolean {
  if (item.type !== 'text_excerpt') {
    return false
  }
  if (selection.excludedIds.includes(item.id)) {
    return false
  }
  if (selection.filter.filter === 'text_excerpt' && item.type !== 'text_excerpt') {
    return false
  }
  return isItemWithinVaultBatchSnapshot(item, selection.snapshot)
}
