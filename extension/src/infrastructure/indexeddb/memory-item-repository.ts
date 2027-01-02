import { CodedError } from '@/core/common/coded-error'
import { getTextExcerptSourceIdentity } from '@/core/memory/text-excerpt-source'
import {
  buildTextExcerptDedupeKey,
  normalizeExcerptDedupeText
} from '@/core/memory/text-excerpt-dedupe-key'
import { normalizeBookmarkSyncUrl } from '@/core/memory/bookmark-vault-tree'
import {
  isCloudSyncableMemoryItem,
  type SupportedMemoryItemType
} from '@/core/memory/memory-item-type'
import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem,
  type CreateBookmarkInput,
  type CreateTextExcerptInput
} from '@/core/memory/create-memory-item'
import { mergeUniqueStrings } from '@/core/memory/enrich-memory-clues'
import { resolveMemoryItemSavedAtIso } from '@/core/memory/memory-item-saved-at'
import { MemoryItemSchema, safeParseMemoryItem, type MemoryItem } from '@/core/memory/memory-item'
import {
  getCurrentOwnerId,
  getOrCreateLocalProfile
} from '@/infrastructure/identity/local-profile-service'
import {
  ACTIVE_INDEX_BACKFILL_BATCH_SIZE,
  ACTIVE_INDEX_BACKFILL_META_STORE,
  ACTIVE_INDEX_BACKFILL_SCHEMA_VERSION,
  EXCERPT_DEDUPE_META_STORE,
  KEYWORD_INDEX_PUT_MANY_INCREMENTAL_MAX,
  MEMORY_ITEM_INDEX_BY_OWNER,
  MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_SAVED_AT,
  MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_UPDATED,
  MEMORY_ITEM_INDEX_BY_OWNER_CHROME_BOOKMARK,
  MEMORY_ITEM_INDEX_BY_OWNER_SAVED_AT,
  MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_SAVED_AT,
  MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_UPDATED,
  MEMORY_ITEM_INDEX_BY_OWNER_TYPE_DEDUPE_SOURCE,
  MEMORY_ITEM_INDEX_BY_OWNER_TYPE_SAVED_AT,
  MEMORY_ITEM_INDEX_BY_OWNER_TYPE_UPDATED,
  MEMORY_ITEM_INDEX_BY_OWNER_UPDATED,
  MEMORY_ITEM_SOFT_DELETE_BATCH_CHUNK_SIZE,
  MEMORY_ITEM_STORE,
  MEMORY_MEDIA_REF_INDEX_BY_OWNER,
  MEMORY_MEDIA_REF_STORE,
  MEMORY_REGION_PREVIEW_INDEX_BY_OWNER,
  MEMORY_REGION_PREVIEW_STORE,
  SAVED_AT_BACKFILL_BATCH_SIZE,
  SAVED_AT_BACKFILL_META_STORE,
  SAVED_AT_BACKFILL_SCHEMA_VERSION
} from '@/infrastructure/indexeddb/constants'
import type { MemoryMediaRefRecord } from '@/infrastructure/indexeddb/memory-media-types'
import {
  MemoryMediaRefRecordSchema,
  buildMemoryMediaRefId
} from '@/infrastructure/indexeddb/memory-media-types'
import {
  MEMORY_OWNER_TYPE_LEGACY_SCAN_CAP,
  MEMORY_OWNER_TYPE_SCAN_PAGE_SIZE
} from '@/infrastructure/indexeddb/memory-owner-type-scan'
import { resolveBookmarkNoteFromAnnotation } from '@/infrastructure/indexeddb/bookmark-note-projection'
import { initializeMemoryDatabase } from '@/infrastructure/indexeddb/memory-db'
import { listDistinctOwnerIdsFromStore } from '@/infrastructure/indexeddb/list-distinct-owner-ids'
import { keywordIndexRepository } from '@/infrastructure/indexeddb/keyword-index-repository'
import { buildCaptureDreamingPreprocess } from '@/core/dreaming/capture-dreaming-preprocess'
import { dreamingDuplicateGroupRepository } from '@/infrastructure/indexeddb/dreaming-duplicate-group-repository'
import { memoryLinkStatusRepository } from '@/infrastructure/indexeddb/memory-link-status-repository'
import { memoryNoteEmbeddingRepository } from '@/infrastructure/indexeddb/memory-note-embedding-repository'
import { pagePreviewRepository } from '@/infrastructure/indexeddb/page-preview-repository'
import { regionPreviewRepository } from '@/infrastructure/indexeddb/region-preview-repository'
import { normalizePagePreviewUrlKey } from '@/infrastructure/indexeddb/page-preview-types'
import { memoryNotesMetaRepository } from '@/infrastructure/indexeddb/memory-notes-meta-repository'
import { memoryNotesRepository } from '@/infrastructure/indexeddb/memory-notes-repository'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import {
  idbIndexGetAllKeys,
  idbIndexGetAllValues
} from '@/infrastructure/indexeddb/idb-index-get-all'
import { reconcilePendingVaultPurgeAfterOwnerWrite } from '@/infrastructure/identity/reconcile-pending-vault-purge-on-owner-write'
import { indexedDBManager, requestToPromise } from '@/infrastructure/indexeddb/manager'
import { logger } from '@/infrastructure/logging/logger'
import { bumpMemoryUrlRevision } from '@/infrastructure/memory/memory-url-revision'
import {
  addChromeBookmarkDeleteTombstones,
  readChromeBookmarkDeleteTombstoneIds
} from '@/infrastructure/storage/chrome-bookmark-delete-tombstone-storage'
import {
  extractDocumentIndexTokens,
  sameTokenSet
} from '@/core/recall/extract-document-index-tokens'
import { normalizeRecallText } from '@/core/recall/keyword-filter'

/** 条目主 URL（书签 url / 摘录 sourceUrl）；无则 null。 */
function memoryItemPrimaryUrl(item: MemoryItem): string | null {
  if (item.type === 'bookmark') {
    return item.payload.url
  }
  if (item.type === 'text_excerpt') {
    return item.payload.sourceUrl ?? null
  }
  return null
}

/**
 * Chrome 同步权威字段是否与入参一致（用于 upsert 未变跳过）。
 * 不含附注/行为计数——那些由本机保留，不因 Chrome 树刷新而变。
 */
function bookmarkChromeSyncFieldsUnchanged(
  existing: Extract<MemoryItem, { type: 'bookmark' }>,
  payload: CreateBookmarkInput['payload']
): boolean {
  const sameOptional = (a: string | undefined, b: string | undefined): boolean =>
    (a ?? undefined) === (b ?? undefined)
  return (
    existing.payload.title === payload.title &&
    existing.payload.url === payload.url &&
    sameOptional(existing.payload.parentFolderId, payload.parentFolderId) &&
    sameOptional(existing.payload.chromeCreatedAt, payload.chromeCreatedAt) &&
    sameOptional(existing.payload.faviconUrl, payload.faviconUrl) &&
    existing.payload.chromeBookmarkId === payload.chromeBookmarkId
  )
}

/**
 * 入参是否带有不可跳过的 clues 补丁（有则必须 put，避免早退丢掉 enrichment）。
 */
function bookmarkUpsertHasCluesPatch(input: CreateBookmarkInput): boolean {
  return input.clues != null && Object.keys(input.clues).length > 0
}

/** ISO 时间统一为三位毫秒（`…SSS Z`），避免水位字符串比较漏同秒不同格式。 */
function normalizeIsoDatetimeMs(iso: string): string {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) {
    return iso
  }
  return new Date(ms).toISOString()
}

/** 统一计算三位毫秒 ISO 格式的 savedAt（供落盘、回填与回退排序共享）。 */
function resolveNormalizedSavedAt(item: MemoryItem): string {
  return normalizeIsoDatetimeMs(resolveMemoryItemSavedAtIso(item))
}

/**
 * 落盘前规范化：强制派生 `savedAt`（resolveMemoryItemSavedAtIso）、活条目稀疏索引键
 * （`activeUpdatedAt` / `activeSavedAt`，仅未软删行写入；软删墓碑缺省使 IDB 稀疏索引 100% 跳过）与
 * text_excerpt `payload.dedupeSourceKey`（不信任入参）；时间戳统一三位毫秒。
 */
function normalizeMemoryItemForPersist(item: MemoryItem): MemoryItem {
  const { activeUpdatedAt: _dropAU, activeSavedAt: _dropAS, ...restItem } = item
  const normalizedUpdatedAt = normalizeIsoDatetimeMs(restItem.updatedAt)
  const isDeleted = restItem.deletedAt != null
  const withMs = {
    ...restItem,
    createdAt: normalizeIsoDatetimeMs(restItem.createdAt),
    updatedAt: normalizedUpdatedAt,
    ...(isDeleted
      ? { deletedAt: normalizeIsoDatetimeMs(restItem.deletedAt!) }
      : { deletedAt: null })
  }
  const savedAt = resolveNormalizedSavedAt(withMs)
  const activeIndexFields = isDeleted
    ? {}
    : { activeUpdatedAt: normalizedUpdatedAt, activeSavedAt: savedAt }
  if (withMs.type !== 'text_excerpt') {
    return MemoryItemSchema.parse({
      ...withMs,
      savedAt,
      ...activeIndexFields
    })
  }
  const dedupeSourceKey = getTextExcerptSourceIdentity(withMs.payload)
  return MemoryItemSchema.parse({
    ...withMs,
    savedAt,
    ...activeIndexFields,
    payload: {
      ...withMs.payload,
      dedupeSourceKey
    }
  })
}

/** 轻量预检 raw 行是否为软删墓碑（游标/批读进入 safeParseMemoryItem 前截断，零 Zod 开销）。 */
function isRawMemoryRowSoftDeleted(raw: unknown): boolean {
  return (
    raw != null && typeof raw === 'object' && (raw as Record<string, unknown>).deletedAt != null
  )
}

/** 轻量校验有效条目行（含软删，不跑全行 Zod）。 */
function isLightweightValidMemoryRow(
  raw: unknown,
  ownerId: string,
  type?: SupportedMemoryItemType
): boolean {
  if (!raw || typeof raw !== 'object') {
    return false
  }
  const record = raw as Record<string, unknown>
  if (typeof record.id !== 'string' || record.id.length === 0) {
    return false
  }
  if (record.ownerId !== ownerId) {
    return false
  }
  if (record.type !== 'bookmark' && record.type !== 'text_excerpt') {
    return false
  }
  if (type != null && record.type !== type) {
    return false
  }
  return true
}

/** 轻量校验活条目行（不跑全行 Zod，供 countActiveByOwnerLightweight 等使用）。 */
function isLightweightActiveMemoryRow(
  raw: unknown,
  ownerId: string,
  type?: SupportedMemoryItemType
): boolean {
  if (!isLightweightValidMemoryRow(raw, ownerId, type)) {
    return false
  }
  return (raw as Record<string, unknown>).deletedAt == null
}

function parseActiveIndexBackfillMeta(
  raw: unknown,
  ownerId: string
): ActiveIndexBackfillMeta | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const bag = raw as Record<string, unknown>
  if (bag.ownerId !== ownerId) {
    return null
  }
  if (bag.schemaVersion !== ACTIVE_INDEX_BACKFILL_SCHEMA_VERSION) {
    return null
  }
  if (typeof bag.completedAt !== 'string' || bag.completedAt.length === 0) {
    return null
  }
  return {
    ownerId,
    schemaVersion: bag.schemaVersion,
    completedAt: bag.completedAt,
    updatedCount: typeof bag.updatedCount === 'number' ? bag.updatedCount : 0,
    scannedCount: typeof bag.scannedCount === 'number' ? bag.scannedCount : 0
  }
}

/** 读取只读事务内 active_index_backfill_meta，判定指定稀疏索引是否可放行。 */
async function isActiveSparseIndexReadyInTx(
  transaction: IDBTransaction,
  store: IDBObjectStore,
  ownerId: string,
  indexName: string
): Promise<boolean> {
  if (
    !store.indexNames.contains(indexName) ||
    !transaction.objectStoreNames.contains(ACTIVE_INDEX_BACKFILL_META_STORE)
  ) {
    return false
  }
  const rawMeta = await requestToPromise(
    transaction.objectStore(ACTIVE_INDEX_BACKFILL_META_STORE).get(ownerId)
  )
  return parseActiveIndexBackfillMeta(rawMeta, ownerId) != null
}

function parseSavedAtBackfillMeta(raw: unknown, ownerId: string): SavedAtBackfillMeta | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const bag = raw as Record<string, unknown>
  if (bag.ownerId !== ownerId) {
    return null
  }
  if (bag.schemaVersion !== SAVED_AT_BACKFILL_SCHEMA_VERSION) {
    return null
  }
  if (typeof bag.completedAt !== 'string' || bag.completedAt.length === 0) {
    return null
  }
  return {
    ownerId,
    schemaVersion: bag.schemaVersion,
    completedAt: bag.completedAt,
    updatedCount: typeof bag.updatedCount === 'number' ? bag.updatedCount : 0,
    scannedCount: typeof bag.scannedCount === 'number' ? bag.scannedCount : 0
  }
}

/** UTF-16 码元序比较（与 IndexedDB B-tree 字符串键序完全一致）。 */
function compareIdbString(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/** upsertBookmarkFromChrome 结果：wrote=false 表示未变跳过（未刷 updatedAt）。 */
export type UpsertBookmarkFromChromeResult = {
  item: MemoryItem
  wrote: boolean
  /** 本次新建行（非复活/非跳过）；用于 og 预览等仅新入库副作用。 */
  createdNew: boolean
}

/**
 * GET_SYNC_STATUS 计数游标用：只读 type / updatedAt / deletedAt，不全行 Zod。
 */
function lightParseMemoryItemForSyncCount(raw: unknown): {
  type: MemoryItem['type']
  updatedAt: string
  deletedAt: string | null
  /** 书签是否带用户亲写附注（clues.note） */
  hasBookmarkNote: boolean
} | null {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const record = raw as Record<string, unknown>
  if (typeof record.type !== 'string' || typeof record.updatedAt !== 'string') {
    return null
  }
  const deletedAt =
    record.deletedAt == null ? null : typeof record.deletedAt === 'string' ? record.deletedAt : null
  if (record.deletedAt != null && deletedAt == null) {
    return null
  }
  let hasBookmarkNote = false
  if (record.type === 'bookmark') {
    const clues = record.clues
    if (clues && typeof clues === 'object' && !Array.isArray(clues)) {
      const note = (clues as Record<string, unknown>).note
      hasBookmarkNote = typeof note === 'string' && note.trim().length > 0
    }
  }
  return {
    type: record.type as MemoryItem['type'],
    updatedAt: record.updatedAt,
    deletedAt,
    hasBookmarkNote
  }
}

/** 金库列表排序：newest=updatedAt 倒序（默认）· oldest=正序。 */
export type ListMemoryItemsSort = 'newest' | 'oldest'

export interface ListMemoryItemsOptions {
  type?: SupportedMemoryItemType
  limit?: number
  /** 跳过前 N 条活条目（软删不占名额；默认 0）。 */
  offset?: number
  includeDeleted?: boolean
  /** 全库子串过滤；空/纯空白=不过滤。须在 offset/limit 之前应用。 */
  query?: string
  /** 默认 newest（与历史 openCursor prev 一致）。 */
  sort?: ListMemoryItemsSort
}

/** savedAt 存量回填完成标记（每 owner 一条，落 saved_at_backfill_meta）。 */
export interface SavedAtBackfillMeta {
  ownerId: string
  schemaVersion: number
  completedAt: string
  updatedCount: number
  scannedCount: number
}

export interface SavedAtBackfillOptions {
  ownerId?: string
  /** 每批扫描/写回上限（默认 500，避免单事务长锁）。 */
  batchSize?: number
  /** 强制重跑（忽略已完成标记；默认 false）。 */
  force?: boolean
  /** 每批完成后的可选回调（让步/监控）。 */
  onBatch?: (progress: {
    scannedCount: number
    updatedCount: number
    batchIndex: number
    done: boolean
  }) => void | Promise<void>
}

export interface SavedAtBackfillResult {
  ownerId: string
  alreadyCompleted: boolean
  scannedCount: number
  updatedCount: number
  batchCount: number
  completedAt: string
}

/** 稀疏活跃索引存量回填完成标记（每 owner 一条，落 active_index_backfill_meta）。 */
export interface ActiveIndexBackfillMeta {
  ownerId: string
  schemaVersion: number
  completedAt: string
  updatedCount: number
  scannedCount: number
}

export interface ActiveIndexBackfillOptions {
  ownerId?: string
  /** 每批扫描/写回上限（默认 500，避免单事务长锁）。 */
  batchSize?: number
  /** 强制重跑（忽略已完成标记；默认 false）。 */
  force?: boolean
  /** 每批完成后的可选回调（让步/监控）。 */
  onBatch?: (progress: {
    scannedCount: number
    updatedCount: number
    batchIndex: number
    done: boolean
  }) => void | Promise<void>
}

export interface ActiveIndexBackfillResult {
  ownerId: string
  alreadyCompleted: boolean
  scannedCount: number
  updatedCount: number
  batchCount: number
  completedAt: string
}

/** savedAt keyset 游标：按 (savedAt DESC, id DESC)（oldest 时 ASC）稳定翻页。 */
export interface MemoryItemSavedAtCursor {
  /** 上页末条目的 savedAt（三位毫秒 ISO） */
  savedAt: string
  /** 上页末条目的 id（同 savedAt 时的稳定 tie-breaker） */
  id: string
}

export interface ListPageBySavedAtCursorOptions {
  /** 指定 ownerId；缺省走 getCurrentOwnerId() */
  ownerId?: string
  /** 可选类型过滤（走 by_owner_type_saved_at）；缺省走 by_owner_saved_at */
  type?: SupportedMemoryItemType
  /** 页大小（默认 100；<= 0 返回空页） */
  limit?: number
  /** 上一页返回的 nextCursor；缺省表示首屏 */
  cursor?: MemoryItemSavedAtCursor | null
  /** 默认 false（跳过软删并自动续读补齐满页） */
  includeDeleted?: boolean
  /** 默认 newest（savedAt DESC, id DESC）；oldest 为 (savedAt ASC, id ASC) */
  sort?: ListMemoryItemsSort
  /** 全库子串过滤；空/纯空白=不过滤 */
  query?: string
}

export interface ListPageBySavedAtCursorResult {
  items: MemoryItem[]
  /** 下一页游标；无更多条目时为 null */
  nextCursor: MemoryItemSavedAtCursor | null
  /** 是否还有更多条目 */
  hasMore: boolean
  /** 本次是否走了 savedAt 索引（false 表示回填未完成门控回退旧路径） */
  usedSavedAtIndex: boolean
}

/** updatedAt 复合游标：按 (updatedAt ASC, id ASC) 稳定分页读取（增量/首次大同步 push 用）。 */
export interface MemoryItemUpdatedAtCursor {
  /** 上页末条目的 updatedAt（ISO） */
  updatedAt: string
  /** 上页末条目的 id（同 updatedAt 时的稳定 tie-breaker） */
  id: string
}

export interface ListPageByUpdatedAtCursorOptions {
  ownerId: string
  /** 页大小（默认 200；<= 0 返回空页） */
  limit?: number
  /** 严格大于该复合游标 (updatedAt, id) 的条目 */
  cursor?: MemoryItemUpdatedAtCursor | null
  /** 下界 updatedAt >= updatedAtGte（无 cursor 时生效，用于增量水位窗） */
  updatedAtGte?: string
  /** 默认 true（同步 push 需含软删墓碑） */
  includeDeleted?: boolean
  /** 默认 false；true 时仅返回云同步面条目（ADR-017 · 仅摘录），避免书签占满页配额 */
  syncableOnly?: boolean
}

export interface ListPageByUpdatedAtCursorResult {
  items: MemoryItem[]
  nextCursor: MemoryItemUpdatedAtCursor | null
  hasMore: boolean
}

export interface ListTailOrPrevPageByUpdatedAtOptions {
  ownerId?: string
  type?: SupportedMemoryItemType
  limit?: number
  /** 向上续载游标（null/缺省 = 直达尾页最后 limit 条） */
  beforeCursor?: MemoryItemUpdatedAtCursor | null
  includeDeleted?: boolean
  query?: string
  /** 目标列表的正向排序：newest=updatedAt 倒序（默认）· oldest=正序 */
  sort?: ListMemoryItemsSort
}

export interface ListTailOrPrevPageByUpdatedAtResult {
  /** 已恢复正向顺序（与 listByOwner 同序） */
  items: MemoryItem[]
  /** 继续向上翻页游标；已到顶部时为 null */
  prevCursor: MemoryItemUpdatedAtCursor | null
  /** 当前窗口之前是否仍有条目 */
  hasPrev: boolean
}

/**
 * 金库 LIST query 命中：归一化后子串包含（OR）。
 * 字段：标题 / 摘录正文 / 附注 / URL 全文。
 */
function memoryItemMatchesVaultQuery(item: MemoryItem, normalizedQuery: string): boolean {
  if (!normalizedQuery) {
    return true
  }
  const fields: string[] = []
  const title = item.clues.title?.trim()
  if (title) {
    fields.push(title)
  }
  const note = item.clues.note?.trim()
  if (note) {
    fields.push(note)
  }
  if (item.type === 'bookmark') {
    fields.push(item.payload.title)
    fields.push(item.payload.url)
  } else {
    fields.push(item.payload.pageTitle)
    fields.push(item.payload.selectedText)
    if (item.payload.sourceUrl) {
      fields.push(item.payload.sourceUrl)
    }
    if (item.payload.sourceLabel) {
      fields.push(item.payload.sourceLabel)
    }
  }
  return fields.some(field => normalizeRecallText(field).includes(normalizedQuery))
}

/** 书签树对齐：Chrome 书签 id / URL → MemoryItem.id */
export interface BookmarkSyncAlignment {
  byChromeBookmarkId: Map<string, string>
  byUrl: Map<string, string>
  /** MemoryItem.id → 非空附注 */
  noteByMemoryId: Map<string, string>
  /** MemoryItem.id → 保存/创建时刻 ISO（书签 chromeCreatedAt 优先） */
  savedAtByMemoryId: Map<string, string>
}

/**
 * auto_extract 按 URL 查找结果（AG-OPT-04：禁止静默截断）。
 * beyondLegacyScanCap=true 表示已越过历史 5000 硬窗仍继续分页。
 */
export interface AutoExtractLookupResult {
  item: MemoryItem | null
  /** 是否已越过历史 5000 硬窗继续扫描 */
  beyondLegacyScanCap: boolean
  /** 已扫描的活跃摘录条数（命中可提前停止） */
  scannedCount: number
}

export type CreateTextExcerptBatchResultItem =
  { ok: true; item: MemoryItem; duplicate: boolean } | { ok: false; error: unknown }

export interface CreateTextExcerptsBatchOptions {
  ownerId?: string
  localProfileId?: string
  dedupeMap?: Map<string, MemoryItem>
  deferSideEffects?: boolean
}

export interface SoftDeleteManyOptions {
  ownerId?: string
  /** 单块软删条数（默认 MEMORY_ITEM_SOFT_DELETE_BATCH_CHUNK_SIZE=200）。 */
  chunkSize?: number
  /**
   * 跨分块批量删除总条数提示（例如 UI 按 150–200 分块调 DELETE_MEMORY_ITEMS_BATCH 时传入总条数），
   * 用于决定倒排是否走 markDirty 延后重建而非逐块增量 diff。
   */
  totalCountHint?: number
  /** 为 true 时对书签先批量单次 RMW 写 Chrome 墓碑再软删（墓碑写失败则书签记入 failedIds 不软删）。 */
  writeBookmarkTombstones?: boolean
  /** 为 true 时在存在框选裁剪数据时按块批量删 region_previews（无数据时不开事务）。 */
  deleteRegionPreviews?: boolean
}

export interface SoftDeleteManyResult {
  deletedIds: string[]
  notFoundIds: string[]
  failedIds: string[]
  newlyDeletedCount: number
  hasDeletedExcerpt: boolean
  hasDeletedBookmark: boolean
}

const DREAMING_DUPLICATE_GROUP_BATCH_CHUNK_SIZE = 2000

/** 本地墓碑默认留存天数（仅清理已确认上云且超留存期的软删行）。 */
export const LOCAL_TOMBSTONE_RETENTION_DAYS = 90
/** 本地墓碑回收单批上限。 */
export const LOCAL_TOMBSTONE_PRUNE_BATCH_SIZE = 200

export class MemoryItemRepository {
  /** 确保数据库已初始化。 */
  async ensureReady(): Promise<void> {
    await initializeMemoryDatabase()
  }

  /** 写入 Bookmark MemoryItem；若有 annotation 则投影 clues.note（禁止空灌覆盖）。 */
  async createBookmark(input: CreateBookmarkInput): Promise<MemoryItem> {
    const item = await this.buildBookmarkItem(input)
    if (item.type !== 'bookmark') {
      throw new Error('createBookmark_expected_bookmark')
    }
    const projected = await resolveBookmarkNoteFromAnnotation({
      ownerId: item.ownerId,
      url: item.payload.url,
      ...(item.clues.note != null ? { incomingNote: item.clues.note } : {})
    })
    const withNote: MemoryItem =
      projected === item.clues.note?.trim() || (projected == null && !item.clues.note?.trim())
        ? item
        : {
            ...item,
            clues: projected
              ? { ...item.clues, note: projected }
              : (() => {
                  const next = { ...item.clues }
                  delete next.note
                  return next
                })()
          }
    return this.put(withNote)
  }

  /**
   * 写入 Text Excerpt MemoryItem（find-or-create）。
   * 去重键：(ownerId, 来源身份, normalizedText)；
   * 来源身份 = {@link getTextExcerptSourceIdentity}（有 URL 用 URL；否则 sourceLabel；皆无为空串）。
   * normalizedText = trim + 10_000 截断（与 `normalizeTextExcerptSelection` 一致；不做空白/大小写折叠）。
   * **不要**复用 Dreaming 折叠键（折叠键不拼来源身份，跨页同句会折）。
   * 软删行不参与匹配（删除是明确意图，重存应建新条）。
   * 查找走 `by_owner_type_dedupe_source` 收窄候选；禁止写锁内扫全类型。
   */
  async createTextExcerpt(
    input: CreateTextExcerptInput,
    options?: {
      /**
       * 在得知落库条目后构建媒体 refs（与 put **同一事务**）。
       * 去重命中不调用。由 application 注入，避免 infrastructure→application 依赖。
       */
      buildMediaRefs?: (item: MemoryItem) => Promise<readonly MemoryMediaRefRecord[]>
    }
  ): Promise<{ item: MemoryItem; duplicate: boolean; mediaRefCount: number }> {
    const candidate = await this.buildTextExcerptItem(input)
    if (candidate.type !== 'text_excerpt') {
      throw new Error('createTextExcerpt 期望 text_excerpt')
    }
    const normalizedText = normalizeExcerptDedupeText(candidate.payload.selectedText)
    // 查找键与落盘键同一派生口径，不信任入参 payload.dedupeSourceKey
    const sourceIdentity = getTextExcerptSourceIdentity(candidate.payload)
    const toPersist = normalizeMemoryItemForPersist(candidate)

    const mediaRefs: readonly MemoryMediaRefRecord[] = options?.buildMediaRefs
      ? await options.buildMediaRefs(toPersist)
      : []

    await this.ensureReady()
    await this.ensureExcerptDedupeSourceKeysBackfilled(candidate.ownerId)

    const storeNames =
      mediaRefs.length > 0
        ? ([MEMORY_ITEM_STORE, MEMORY_MEDIA_REF_STORE] as const)
        : ([MEMORY_ITEM_STORE] as const)

    // 同一 readwrite 事务内先查后写，防并发重复保存竞态；媒体 refs 同事务
    const found = await indexedDBManager.withTransaction(
      [...storeNames],
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_ITEM_STORE)
        const dedupeIndex = store.index(MEMORY_ITEM_INDEX_BY_OWNER_TYPE_DEDUPE_SOURCE)
        const raws = await requestToPromise(
          dedupeIndex.getAll([candidate.ownerId, 'text_excerpt', sourceIdentity])
        )
        const candidates = (Array.isArray(raws) ? raws : raws == null ? [] : [raws])
          .map(raw => safeParseMemoryItem(raw))
          .filter((item): item is MemoryItem => item != null)

        // 多候选按 updatedAt 降序取最新（存量重复时避免命中最旧）
        const existing =
          candidates
            .filter(
              item =>
                item.type === 'text_excerpt' &&
                item.deletedAt == null &&
                getTextExcerptSourceIdentity(item.payload) === sourceIdentity &&
                normalizeExcerptDedupeText(item.payload.selectedText) === normalizedText
            )
            .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] ?? null

        if (existing) {
          // 命中：不 put、不写倒排、不写 duplicate-group（落库时已写过）
          return { item: existing, duplicate: true as const, mediaRefCount: 0 }
        }

        // 未命中：事务内落库；token diff / dreaming 在事务外走 put 同款副作用
        await requestToPromise(store.put(toPersist))

        let mediaRefCount = 0
        if (mediaRefs.length > 0) {
          const refStore = transaction.objectStore(MEMORY_MEDIA_REF_STORE)
          for (const ref of mediaRefs) {
            const patched = {
              ...ref,
              ownerId: toPersist.ownerId,
              memoryItemId: toPersist.id,
              id: buildMemoryMediaRefId(toPersist.ownerId, toPersist.id, ref.refKey)
            }
            const parsed = MemoryMediaRefRecordSchema.safeParse(patched)
            if (!parsed.success) {
              logger.warn('Memory', '摘录媒体 ref schema 失败，跳过', {
                issues: parsed.error.issues.slice(0, 3)
              })
              continue
            }
            await requestToPromise(refStore.put(parsed.data))
            mediaRefCount += 1
          }
        }
        return { item: toPersist, duplicate: false as const, mediaRefCount }
      }
    )

    if (found.duplicate) {
      return { item: found.item, duplicate: true, mediaRefCount: 0 }
    }

    bumpMemoryUrlRevision()
    // 复用 put 的 token-diff + dreaming-link 副作用（新建路径；无 previous）
    await this.applyPutSideEffects(found.item, null)
    return {
      item: found.item,
      duplicate: false,
      mediaRefCount: found.mediaRefCount
    }
  }

  /**
   * 一次性加载当前 owner 全部未软删 text_excerpt 的去重映射（dedupeKey -> 最新 MemoryItem）。
   * 供批量导入预先拉取去重集合，避免逐条 getAll / getById 事务。
   */
  async loadActiveTextExcerptDedupeMap(ownerId?: string): Promise<Map<string, MemoryItem>> {
    await this.ensureReady()
    const resolvedOwnerId = ownerId ?? (await getCurrentOwnerId())
    await this.ensureExcerptDedupeSourceKeysBackfilled(resolvedOwnerId)

    return indexedDBManager.withTransaction(
      [MEMORY_ITEM_STORE, ACTIVE_INDEX_BACKFILL_META_STORE],
      'readonly',
      async transaction => {
        const store = transaction.objectStore(MEMORY_ITEM_STORE)
        const useActiveIndex = await isActiveSparseIndexReadyInTx(
          transaction,
          store,
          resolvedOwnerId,
          MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_UPDATED
        )
        const index = store.index(
          useActiveIndex
            ? MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_UPDATED
            : MEMORY_ITEM_INDEX_BY_OWNER_TYPE_UPDATED
        )
        const raws = await idbIndexGetAllValues(index, {
          query: IDBKeyRange.bound(
            [resolvedOwnerId, 'text_excerpt', ''],
            [resolvedOwnerId, 'text_excerpt', '\uffff']
          ),
          direction: 'next'
        })

        const dedupeMap = new Map<string, MemoryItem>()
        for (const raw of raws) {
          if (isRawMemoryRowSoftDeleted(raw)) {
            continue
          }
          const item = safeParseMemoryItem(raw)
          if (!item || item.type !== 'text_excerpt' || item.deletedAt != null) {
            continue
          }
          const key = buildTextExcerptDedupeKey(item.payload)
          const prev = dedupeMap.get(key)
          if (!prev || item.updatedAt.localeCompare(prev.updatedAt) > 0) {
            dedupeMap.set(key, item)
          }
        }
        return dedupeMap
      }
    )
  }

  /**
   * 批量写入 Text Excerpt（单事务多 put + 批量去重 + 单条失败隔离）。
   * - 复用外部传入的 `dedupeMap`（若有）并就地写入新条目，跨分块天然去重；
   * - 单条校验/构建失败只记该条 `{ ok: false, error }`，不阻塞同块其余条目；
   * - 整块单事务 put 异常时自动回退逐条 put，保留单条失败语义不整批回滚；
   * - `deferSideEffects: true` 时由调用方收尾统一调 {@link applyBatchTextExcerptSideEffects}。
   */
  async createTextExcerptsBatch(
    inputs: readonly CreateTextExcerptInput[],
    options: CreateTextExcerptsBatchOptions = {}
  ): Promise<CreateTextExcerptBatchResultItem[]> {
    if (inputs.length === 0) {
      return []
    }

    const ownerId = options.ownerId ?? (await getCurrentOwnerId())
    const localProfileId =
      options.localProfileId ?? (await getOrCreateLocalProfile()).localProfileId
    await this.ensureReady()
    const dedupeMap = options.dedupeMap ?? (await this.loadActiveTextExcerptDedupeMap(ownerId))

    const results = new Array<CreateTextExcerptBatchResultItem>(inputs.length)
    const pendingWrites: Array<{ index: number; dedupeKey: string; item: MemoryItem }> = []

    for (let i = 0; i < inputs.length; i += 1) {
      const input = inputs[i]
      if (!input) {
        results[i] = { ok: false, error: new Error('missing_input') }
        continue
      }
      let toPersist: MemoryItem
      try {
        const candidate = createTextExcerptMemoryItem({
          ...input,
          ownerId,
          sourceLocalProfileId: localProfileId
        })
        toPersist = normalizeMemoryItemForPersist(candidate)
      } catch (error) {
        results[i] = { ok: false, error }
        continue
      }

      if (toPersist.type !== 'text_excerpt') {
        results[i] = { ok: false, error: new Error('createTextExcerptsBatch 期望 text_excerpt') }
        continue
      }

      const dedupeKey = buildTextExcerptDedupeKey(toPersist.payload)
      const existing = dedupeMap.get(dedupeKey)
      if (existing) {
        results[i] = { ok: true, item: existing, duplicate: true }
        continue
      }

      dedupeMap.set(dedupeKey, toPersist)
      pendingWrites.push({ index: i, dedupeKey, item: toPersist })
      results[i] = { ok: true, item: toPersist, duplicate: false }
    }

    const createdItems: MemoryItem[] = []
    if (pendingWrites.length > 0) {
      try {
        await indexedDBManager.withTransaction(
          MEMORY_ITEM_STORE,
          'readwrite',
          async transaction => {
            const store = transaction.objectStore(MEMORY_ITEM_STORE)
            await Promise.all(pendingWrites.map(entry => requestToPromise(store.put(entry.item))))
          }
        )
        for (const entry of pendingWrites) {
          createdItems.push(entry.item)
        }
      } catch {
        // 整块单事务异常时降级逐条写入，保证单条失败隔离且不整批回滚
        for (const entry of pendingWrites) {
          try {
            await indexedDBManager.withTransaction(
              MEMORY_ITEM_STORE,
              'readwrite',
              async transaction => {
                const store = transaction.objectStore(MEMORY_ITEM_STORE)
                await requestToPromise(store.put(entry.item))
              }
            )
            createdItems.push(entry.item)
          } catch (error) {
            dedupeMap.delete(entry.dedupeKey)
            results[entry.index] = { ok: false, error }
          }
        }
      }
    }

    if (createdItems.length > 0) {
      bumpMemoryUrlRevision()
      reconcilePendingVaultPurgeAfterOwnerWrite(ownerId)
      if (options.deferSideEffects !== true) {
        await this.applyBatchTextExcerptSideEffects(ownerId, createdItems)
      }
    }

    return results
  }

  /**
   * 批量写入后的派生副作用：倒排索引（小批增量 / 大批 markDirty 延后重建）与 Dreaming duplicate-group（分块单事务）。
   * 派生失败独立捕获，绝不阻塞或回滚已落库的主条目。
   */
  async applyBatchTextExcerptSideEffects(
    ownerId: string,
    items: readonly MemoryItem[]
  ): Promise<void> {
    const activeItems = items.filter(item => item.deletedAt == null)
    if (activeItems.length === 0) {
      return
    }

    try {
      if (activeItems.length > KEYWORD_INDEX_PUT_MANY_INCREMENTAL_MAX) {
        await keywordIndexRepository.markDirty(ownerId)
      } else {
        const diffs = activeItems.map(item => ({
          itemId: item.id,
          previousTokens: [] as string[],
          nextTokens: extractDocumentIndexTokens(item)
        }))
        const hasTokens = diffs.some(diff => diff.nextTokens.length > 0)
        if (hasTokens) {
          const applied = await keywordIndexRepository.applyItemTokenDiffs({
            ownerId,
            diffs
          })
          if (!applied.applied) {
            await keywordIndexRepository.markDirty(ownerId)
          }
        }
      }
    } catch (error) {
      logger.warn('Memory', '批量导入倒排索引更新失败（主条目已落库，标 dirty 待重建）', {
        ownerId,
        count: activeItems.length,
        error: error instanceof Error ? error.message : String(error)
      })
      try {
        await keywordIndexRepository.markDirty(ownerId)
      } catch {
        // best effort
      }
    }

    try {
      for (let i = 0; i < activeItems.length; i += DREAMING_DUPLICATE_GROUP_BATCH_CHUNK_SIZE) {
        const chunk = activeItems.slice(i, i + DREAMING_DUPLICATE_GROUP_BATCH_CHUNK_SIZE)
        await dreamingDuplicateGroupRepository.upsertLinks(
          chunk.map(item => buildCaptureDreamingPreprocess(item))
        )
      }
    } catch (error) {
      logger.warn('Dreaming', 'duplicate-group 批量写入失败（主条目已落库）', {
        ownerId,
        count: activeItems.length,
        error: error instanceof Error ? error.message : String(error)
      })
    }
  }

  /**
   * 旧库缺 `payload.dedupeSourceKey` 时一次性回填并打 meta（自愈；正常路径不再全类型扫描）。
   * 写入口已强制补键后，本门禁仍保留给升库前存量；readwrite 内二次查 meta 防并发双扫。
   */
  private async ensureExcerptDedupeSourceKeysBackfilled(ownerId: string): Promise<void> {
    const meta = await indexedDBManager.withTransaction(
      EXCERPT_DEDUPE_META_STORE,
      'readonly',
      async transaction => {
        return requestToPromise(transaction.objectStore(EXCERPT_DEDUPE_META_STORE).get(ownerId))
      }
    )
    if (meta && typeof meta === 'object' && 'backfilledAt' in meta) {
      return
    }

    await indexedDBManager.withTransaction(
      [MEMORY_ITEM_STORE, EXCERPT_DEDUPE_META_STORE],
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_ITEM_STORE)
        const metaStore = transaction.objectStore(EXCERPT_DEDUPE_META_STORE)
        // 并发：另一事务可能已扫完并写了 backfilledAt
        const metaAgain = await requestToPromise(metaStore.get(ownerId))
        if (metaAgain && typeof metaAgain === 'object' && 'backfilledAt' in metaAgain) {
          return
        }
        const typeIndex = store.index(MEMORY_ITEM_INDEX_BY_OWNER_TYPE_UPDATED)
        const range = IDBKeyRange.bound(
          [ownerId, 'text_excerpt', ''],
          [ownerId, 'text_excerpt', '\uffff']
        )
        await new Promise<void>((resolve, reject) => {
          const request = typeIndex.openCursor(range)
          request.onsuccess = () => {
            const cursor = request.result
            if (!cursor) {
              resolve()
              return
            }
            const item = safeParseMemoryItem(cursor.value)
            if (item && item.type === 'text_excerpt') {
              const key = getTextExcerptSourceIdentity(item.payload)
              if (item.payload.dedupeSourceKey !== key) {
                const next = normalizeMemoryItemForPersist(item)
                const updateRequest = cursor.update(next)
                updateRequest.onsuccess = () => {
                  cursor.continue()
                }
                updateRequest.onerror = () =>
                  reject(updateRequest.error ?? new Error('摘录去重回填 update 失败'))
                return
              }
            }
            cursor.continue()
          }
          request.onerror = () => reject(request.error ?? new Error('摘录去重回填游标失败'))
        })
        await requestToPromise(metaStore.put({ ownerId, backfilledAt: new Date().toISOString() }))
      }
    )
    logger.info('Memory', '摘录去重 dedupeSourceKey 已回填', { ownerId })
  }

  /** 按 ID 读取；ownerId 不匹配或已软删时返回 null（除非 includeDeleted）。 */
  async getById(
    id: string,
    ownerId?: string,
    options: { includeDeleted?: boolean } = {}
  ): Promise<MemoryItem | null> {
    await this.ensureReady()
    const resolvedOwnerId = ownerId ?? (await getCurrentOwnerId())

    return indexedDBManager.withTransaction(MEMORY_ITEM_STORE, 'readonly', async transaction => {
      const store = transaction.objectStore(MEMORY_ITEM_STORE)
      const raw = await requestToPromise(store.get(id))
      const item = safeParseMemoryItem(raw)
      if (!item || item.ownerId !== resolvedOwnerId) {
        return null
      }
      if (!options.includeDeleted && item.deletedAt != null) {
        return null
      }
      return item
    })
  }

  /**
   * 按 Chrome 书签 ID 查找当前用户的 Bookmark MemoryItem。
   * 默认跳过软删；`includeDeleted` 时优先返回未删行，否则取更新最近的软删行（供 upsert 同 id 复活）。
   */
  async getByChromeBookmarkId(
    chromeBookmarkId: string,
    ownerId?: string,
    options: { includeDeleted?: boolean } = {}
  ): Promise<MemoryItem | null> {
    await this.ensureReady()
    const resolvedOwnerId = ownerId ?? (await getCurrentOwnerId())
    const includeDeleted = options.includeDeleted ?? false

    return indexedDBManager.withTransaction(MEMORY_ITEM_STORE, 'readonly', async transaction => {
      const index = transaction
        .objectStore(MEMORY_ITEM_STORE)
        .index(MEMORY_ITEM_INDEX_BY_OWNER_CHROME_BOOKMARK)
      const raws = await requestToPromise(index.getAll([resolvedOwnerId, chromeBookmarkId]))
      const list = (Array.isArray(raws) ? raws : raws == null ? [] : [raws])
        .map(raw => safeParseMemoryItem(raw))
        .filter((item): item is MemoryItem => {
          return item != null && item.ownerId === resolvedOwnerId && item.type === 'bookmark'
        })

      const active = list.filter(item => item.deletedAt == null)
      if (active.length > 0) {
        return active[0] ?? null
      }
      if (!includeDeleted) {
        return null
      }
      const deleted = list.toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      return deleted[0] ?? null
    })
  }

  /**
   * 从 Chrome 书签 upsert Bookmark MemoryItem。
   * 已存在（含软删）则同 id 更新标题/URL 并清 deletedAt；不存在则新建。
   * 若 chromeBookmarkId 在墓碑集中：不复活、不新建（用户 Yiveno 侧删除优先于 Chrome 仍在）。
   */
  async upsertBookmarkFromChrome(
    input: CreateBookmarkInput
  ): Promise<UpsertBookmarkFromChromeResult> {
    const chromeBookmarkId = input.payload.chromeBookmarkId
    if (!chromeBookmarkId) {
      const item = await this.createBookmark(input)
      return { item, wrote: true, createdNew: true }
    }

    const existing = await this.getByChromeBookmarkId(chromeBookmarkId, undefined, {
      includeDeleted: true
    })

    const tombstones = await readChromeBookmarkDeleteTombstoneIds()
    if (tombstones.has(chromeBookmarkId)) {
      logger.info('Memory', 'upsert 跳过墓碑书签（不复活/不新建）', { chromeBookmarkId })
      if (existing && existing.type === 'bookmark') {
        return { item: existing, wrote: false, createdNew: false }
      }
      throw new CodedError('CHROME_BOOKMARK_TOMBSTONED', 'chrome bookmark tombstoned')
    }

    if (!existing || existing.type !== 'bookmark') {
      const item = await this.createBookmark({
        ...input,
        captureEntry: input.captureEntry ?? 'sync'
      })
      return { item, wrote: true, createdNew: true }
    }

    // 活行且 Chrome 权威字段未变、且无 clues 补丁：跳过 put，避免刷 updatedAt / 污染同步 LWW
    if (
      existing.deletedAt == null &&
      !bookmarkUpsertHasCluesPatch(input) &&
      bookmarkChromeSyncFieldsUnchanged(existing, input.payload)
    ) {
      logger.debug('Memory', 'upsert 跳过未变书签（不刷新 updatedAt）', {
        chromeBookmarkId,
        itemId: existing.id
      })
      return { item: existing, wrote: false, createdNew: false }
    }

    const [ownerId, profile] = await Promise.all([getCurrentOwnerId(), getOrCreateLocalProfile()])
    const next = createBookmarkMemoryItem({
      ...input,
      ownerId,
      sourceLocalProfileId: profile.localProfileId,
      captureEntry: input.captureEntry ?? existing.clues.captureEntry ?? 'sync',
      now: () => new Date().toISOString()
    })

    // annotation 真相源优先；无 annotation 时保留既有 clues.note（禁止空灌覆盖）
    const incomingNote = existing.clues.note ?? next.clues.note
    const projectedNote = await resolveBookmarkNoteFromAnnotation({
      ownerId: existing.ownerId,
      url: next.payload.url || existing.payload.url,
      ...(incomingNote != null ? { incomingNote } : {})
    })

    const mergedClues = {
      ...next.clues,
      openCount: existing.clues.openCount,
      lastOpenedAt: existing.clues.lastOpenedAt,
      settledCount: existing.clues.settledCount,
      lastSettledAt: existing.clues.lastSettledAt,
      dismissCount: existing.clues.dismissCount,
      lastDismissedAt: existing.clues.lastDismissedAt,
      tags: mergeUniqueStrings(existing.clues.tags, next.clues.tags),
      keywords: mergeUniqueStrings(existing.clues.keywords, next.clues.keywords),
      entities: mergeUniqueStrings(existing.clues.entities, next.clues.entities)
    }
    if (projectedNote) {
      mergedClues.note = projectedNote
    } else {
      delete mergedClues.note
    }

    const merged: MemoryItem = {
      ...next,
      id: existing.id,
      // Chrome 仍在则复活软删，避免同 chromeBookmarkId 再建一行
      deletedAt: null,
      // 以 Chrome dateAdded 校正近因；无则保留原 createdAt
      createdAt: next.payload.chromeCreatedAt ?? existing.createdAt,
      clues: mergedClues
    }

    const persisted = await this.put(merged)
    return { item: persisted, wrote: true, createdNew: false }
  }

  /** 批量写入 MemoryItem（同一事务）。 */
  async putMany(items: MemoryItem[]): Promise<void> {
    if (items.length === 0) {
      return
    }

    await this.ensureReady()

    const validated = items.map(item => normalizeMemoryItemForPersist(item))
    const previousById = new Map<string, MemoryItem>()
    for (const item of validated) {
      const previous = await this.getById(item.id, item.ownerId, { includeDeleted: true })
      if (previous) {
        previousById.set(item.id, previous)
      }
    }

    await indexedDBManager.withTransaction(MEMORY_ITEM_STORE, 'readwrite', async transaction => {
      const store = transaction.objectStore(MEMORY_ITEM_STORE)
      for (const item of validated) {
        await requestToPromise(store.put(item))
      }
    })
    bumpMemoryUrlRevision()

    const byOwner = new Map<string, typeof validated>()
    for (const item of validated) {
      const list = byOwner.get(item.ownerId) ?? []
      list.push(item)
      byOwner.set(item.ownerId, list)
    }

    for (const ownerId of byOwner.keys()) {
      reconcilePendingVaultPurgeAfterOwnerWrite(ownerId)
    }

    for (const [ownerId, ownerItems] of byOwner) {
      if (ownerItems.length > KEYWORD_INDEX_PUT_MANY_INCREMENTAL_MAX) {
        await keywordIndexRepository.markDirty(ownerId)
        continue
      }

      const diffs = ownerItems.map(item => {
        const previous = previousById.get(item.id)
        return {
          itemId: item.id,
          previousTokens: previous ? extractDocumentIndexTokens(previous) : [],
          nextTokens: extractDocumentIndexTokens(item)
        }
      })

      const hasChange = diffs.some(diff => !sameTokenSet(diff.previousTokens, diff.nextTokens))
      if (!hasChange) {
        continue
      }

      const applied = await keywordIndexRepository.applyItemTokenDiffs({
        ownerId,
        diffs
      })
      if (!applied.applied) {
        await keywordIndexRepository.markDirty(ownerId)
      }
    }
  }

  /** 按 id 批量读取（保持 ids 顺序；缺省/软删跳过）。 */
  async getManyByIds(
    ids: readonly string[],
    ownerId?: string,
    options: { includeDeleted?: boolean } = {}
  ): Promise<MemoryItem[]> {
    if (ids.length === 0) {
      return []
    }

    await this.ensureReady()
    const resolvedOwnerId = ownerId ?? (await getCurrentOwnerId())
    const includeDeleted = options.includeDeleted ?? false

    return indexedDBManager.withTransaction(MEMORY_ITEM_STORE, 'readonly', async transaction => {
      const store = transaction.objectStore(MEMORY_ITEM_STORE)
      const items: MemoryItem[] = []
      for (const id of ids) {
        const raw = await requestToPromise(store.get(id))
        const item = safeParseMemoryItem(raw)
        if (!item || item.ownerId !== resolvedOwnerId) {
          continue
        }
        if (!includeDeleted && item.deletedAt != null) {
          continue
        }
        items.push(item)
      }
      return items
    })
  }

  /** 列出当前用户的 MemoryItem，默认按 updatedAt 倒序。 */
  async listByOwner(options: ListMemoryItemsOptions = {}): Promise<MemoryItem[]> {
    await this.ensureReady()
    const ownerId = await getCurrentOwnerId()
    const rawLimit = options.limit ?? 100
    const limit = Number.isFinite(rawLimit)
      ? Math.max(0, Math.trunc(rawLimit))
      : rawLimit > 0
        ? Number.MAX_SAFE_INTEGER
        : 0
    if (limit === 0) {
      return []
    }
    const rawOffset = options.offset ?? 0
    const offset = Number.isFinite(rawOffset) ? Math.max(0, Math.trunc(rawOffset)) : 0
    const includeDeleted = options.includeDeleted ?? false
    const cursorDirection = options.sort === 'oldest' ? 'next' : 'prev'
    const normalizedQuery = options.query ? normalizeRecallText(options.query) : ''

    return indexedDBManager.withTransaction(
      [MEMORY_ITEM_STORE, ACTIVE_INDEX_BACKFILL_META_STORE],
      'readonly',
      async transaction => {
        const store = transaction.objectStore(MEMORY_ITEM_STORE)
        const activeIndexName = options.type
          ? MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_UPDATED
          : MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_UPDATED
        const useActiveIndex =
          !includeDeleted &&
          (await isActiveSparseIndexReadyInTx(transaction, store, ownerId, activeIndexName))
        const indexName = useActiveIndex
          ? activeIndexName
          : options.type
            ? MEMORY_ITEM_INDEX_BY_OWNER_TYPE_UPDATED
            : MEMORY_ITEM_INDEX_BY_OWNER_UPDATED
        const index = store.index(indexName)

        const lower = options.type ? [ownerId, options.type, ''] : [ownerId, '']
        const upper = options.type ? [ownerId, options.type, '\uffff'] : [ownerId, '\uffff']
        const range = IDBKeyRange.bound(lower, upper)

        const items: MemoryItem[] = []
        let skipped = 0
        let advanced = false

        await new Promise<void>((resolve, reject) => {
          const request = index.openCursor(range, cursorDirection)

          request.onsuccess = () => {
            const cursor = request.result
            if (!cursor) {
              resolve()
              return
            }

            if (!includeDeleted && isRawMemoryRowSoftDeleted(cursor.value)) {
              cursor.continue()
              return
            }

            if (normalizedQuery) {
              // query 扫描：先过滤再计数 offset，凑满 limit 立即早停
              const item = safeParseMemoryItem(cursor.value)
              if (
                item &&
                (includeDeleted || item.deletedAt == null) &&
                memoryItemMatchesVaultQuery(item, normalizedQuery)
              ) {
                if (skipped < offset) {
                  skipped += 1
                } else {
                  items.push(item)
                  if (items.length >= limit) {
                    resolve()
                    return
                  }
                }
              }
              cursor.continue()
              return
            }

            // 无 query：索引游标 advance(offset) + limit 早停；软删不占首部 offset 且窗口内续读补齐
            if (offset > 0 && !advanced) {
              if (!includeDeleted) {
                const head = safeParseMemoryItem(cursor.value)
                if (!head || head.deletedAt != null) {
                  cursor.continue()
                  return
                }
              }
              advanced = true
              cursor.advance(offset)
              return
            }

            const item = safeParseMemoryItem(cursor.value)
            if (item && (includeDeleted || item.deletedAt == null)) {
              items.push(item)
              if (items.length >= limit) {
                resolve()
                return
              }
            }

            cursor.continue()
          }

          request.onerror = () => reject(request.error ?? new Error('IndexedDB 游标读取失败'))
        })

        return items
      }
    )
  }

  /**
   * 反向索引直达尾页 N 条或按 beforeCursor 向上续载（O(limit)，不顺序翻全集）。
   * 稀疏活跃索引就绪时走 by_owner[_type]_active_updated（0 墓碑扫描）；未就绪回退普通索引 + 墓碑快跳。
   * 返回 items 已恢复正向顺序（与 listByOwner 逐条一致）。
   */
  async listTailOrPrevPageByUpdatedAt(
    options: ListTailOrPrevPageByUpdatedAtOptions = {}
  ): Promise<ListTailOrPrevPageByUpdatedAtResult> {
    await this.ensureReady()
    const ownerId = options.ownerId ?? (await getCurrentOwnerId())
    const rawLimit = options.limit ?? 100
    const limit = Number.isFinite(rawLimit)
      ? Math.max(0, Math.trunc(rawLimit))
      : rawLimit > 0
        ? Number.MAX_SAFE_INTEGER
        : 0
    if (limit === 0) {
      return { items: [], prevCursor: null, hasPrev: false }
    }

    const type = options.type
    const includeDeleted = options.includeDeleted ?? false
    const sort: ListMemoryItemsSort = options.sort ?? 'newest'
    // 正向：newest=prev (updatedAt DESC, id DESC)，oldest=next (updatedAt ASC, id ASC)
    // 反向尾页/向上续载：newest=next，oldest=prev
    const reverseDirection: IDBCursorDirection = sort === 'oldest' ? 'prev' : 'next'
    const normalizedQuery = options.query ? normalizeRecallText(options.query) : ''
    const beforeUpdatedAt = options.beforeCursor
      ? normalizeIsoDatetimeMs(options.beforeCursor.updatedAt)
      : null
    const beforeId = options.beforeCursor?.id ?? null

    return indexedDBManager.withTransaction(
      [MEMORY_ITEM_STORE, ACTIVE_INDEX_BACKFILL_META_STORE],
      'readonly',
      async transaction => {
        const store = transaction.objectStore(MEMORY_ITEM_STORE)
        const activeIndexName = type
          ? MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_UPDATED
          : MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_UPDATED
        const useActiveIndex =
          !includeDeleted &&
          (await isActiveSparseIndexReadyInTx(transaction, store, ownerId, activeIndexName))
        const indexName = useActiveIndex
          ? activeIndexName
          : type
            ? MEMORY_ITEM_INDEX_BY_OWNER_TYPE_UPDATED
            : MEMORY_ITEM_INDEX_BY_OWNER_UPDATED
        const index = store.index(indexName)

        let lower: unknown[]
        let upper: unknown[]
        if (beforeUpdatedAt == null) {
          lower = type ? [ownerId, type, ''] : [ownerId, '']
          upper = type ? [ownerId, type, '\uffff'] : [ownerId, '\uffff']
        } else if (reverseDirection === 'next') {
          // sort === 'newest'：反向扫描向更新的时间推进（updatedAt >= beforeUpdatedAt）
          lower = type ? [ownerId, type, beforeUpdatedAt] : [ownerId, beforeUpdatedAt]
          upper = type ? [ownerId, type, '\uffff'] : [ownerId, '\uffff']
        } else {
          // sort === 'oldest'：反向扫描向更旧的时间推进（updatedAt <= beforeUpdatedAt）
          lower = type ? [ownerId, type, ''] : [ownerId, '']
          upper = type ? [ownerId, type, beforeUpdatedAt] : [ownerId, beforeUpdatedAt]
        }
        const range = IDBKeyRange.bound(lower, upper, false, false)

        const collectedReversed: MemoryItem[] = []
        await new Promise<void>((resolve, reject) => {
          const request = index.openCursor(range, reverseDirection)
          request.onsuccess = () => {
            const idbCursor = request.result
            if (!idbCursor) {
              resolve()
              return
            }

            const key = idbCursor.key as unknown[]
            const entryUpdatedAt = String(key[key.length - 1] ?? '')
            const entryId = String(idbCursor.primaryKey)

            if (beforeUpdatedAt != null && beforeId != null && entryUpdatedAt === beforeUpdatedAt) {
              const alreadySeen =
                reverseDirection === 'next' ? entryId <= beforeId : entryId >= beforeId
              if (alreadySeen) {
                idbCursor.continue()
                return
              }
            }

            if (!includeDeleted && isRawMemoryRowSoftDeleted(idbCursor.value)) {
              idbCursor.continue()
              return
            }

            const item = safeParseMemoryItem(idbCursor.value)
            if (
              item &&
              (includeDeleted || item.deletedAt == null) &&
              memoryItemMatchesVaultQuery(item, normalizedQuery)
            ) {
              collectedReversed.push(item)
              if (collectedReversed.length > limit) {
                resolve()
                return
              }
            }

            idbCursor.continue()
          }
          request.onerror = () =>
            reject(request.error ?? new Error('IndexedDB 尾页/向上游标读取失败'))
        })

        const hasPrev = collectedReversed.length > limit
        const pageReversed = hasPrev ? collectedReversed.slice(0, limit) : collectedReversed
        const lastInReverse = pageReversed[pageReversed.length - 1]
        const prevCursor: MemoryItemUpdatedAtCursor | null =
          hasPrev && lastInReverse
            ? { updatedAt: lastInReverse.updatedAt, id: lastInReverse.id }
            : null

        return {
          items: pageReversed.reverse(),
          prevCursor,
          hasPrev
        }
      }
    )
  }

  /**
   * 构建书签同步对齐表（全量，不受列表 UI limit 限制）。
   * 供金库目录树标记是否已写入 Memory。
   */
  async listBookmarkSyncAlignment(): Promise<BookmarkSyncAlignment> {
    const items = await this.listByOwner({
      type: 'bookmark',
      limit: Number.MAX_SAFE_INTEGER
    })

    const byChromeBookmarkId = new Map<string, string>()
    const byUrl = new Map<string, string>()
    const noteByMemoryId = new Map<string, string>()
    const savedAtByMemoryId = new Map<string, string>()

    for (const item of items) {
      if (item.type !== 'bookmark') {
        continue
      }
      const chromeId = item.payload.chromeBookmarkId?.trim()
      if (chromeId) {
        byChromeBookmarkId.set(chromeId, item.id)
      }
      const urlKey = normalizeBookmarkSyncUrl(item.payload.url)
      if (urlKey && !byUrl.has(urlKey)) {
        byUrl.set(urlKey, item.id)
      }
      const note = item.clues.note?.trim()
      if (note) {
        noteByMemoryId.set(item.id, note)
      }
      savedAtByMemoryId.set(item.id, resolveMemoryItemSavedAtIso(item))
    }

    return { byChromeBookmarkId, byUrl, noteByMemoryId, savedAtByMemoryId }
  }

  /**
   * 查找当前 owner 下某 URL 的自动提炼摘录（origin=auto_extract；未软删）。
   * sourceUrl 用规范化键比较（与预览 URL 键一致）。
   * 分页读全；越过历史 5000 硬窗时标记 beyondLegacyScanCap（禁止静默当不存在）。
   */
  async findAutoExtractBySourceUrl(
    sourceUrl: string,
    ownerId?: string
  ): Promise<AutoExtractLookupResult> {
    const urlKey = normalizePagePreviewUrlKey(sourceUrl)
    if (!urlKey) {
      return { item: null, beyondLegacyScanCap: false, scannedCount: 0 }
    }
    const resolvedOwnerId = ownerId ?? (await getCurrentOwnerId())
    let offset = 0
    let scannedCount = 0
    let beyondLogged = false

    for (;;) {
      const page = await this.listByOwner({
        type: 'text_excerpt',
        limit: MEMORY_OWNER_TYPE_SCAN_PAGE_SIZE,
        offset
      })
      if (page.length === 0) {
        break
      }

      for (const item of page) {
        scannedCount += 1
        if (
          item.ownerId !== resolvedOwnerId ||
          item.type !== 'text_excerpt' ||
          item.deletedAt != null
        ) {
          continue
        }
        if (item.payload.origin !== 'auto_extract' || !item.payload.sourceUrl) {
          continue
        }
        const itemKey = normalizePagePreviewUrlKey(item.payload.sourceUrl)
        if (itemKey !== urlKey) {
          continue
        }

        const beyondLegacyScanCap = scannedCount > MEMORY_OWNER_TYPE_LEGACY_SCAN_CAP
        if (beyondLegacyScanCap) {
          logger.warn('Memory', 'auto_extract 命中在历史 5000 窗之外（已续读）', {
            urlKey,
            scannedCount,
            itemId: item.id,
            legacyCap: MEMORY_OWNER_TYPE_LEGACY_SCAN_CAP
          })
        }
        return { item, beyondLegacyScanCap, scannedCount }
      }

      if (!beyondLogged && scannedCount > MEMORY_OWNER_TYPE_LEGACY_SCAN_CAP) {
        beyondLogged = true
        logger.warn('Memory', 'auto_extract 查找已越过历史 5000 硬窗，继续分页', {
          urlKey,
          scannedCount,
          legacyCap: MEMORY_OWNER_TYPE_LEGACY_SCAN_CAP
        })
      }

      if (page.length < MEMORY_OWNER_TYPE_SCAN_PAGE_SIZE) {
        break
      }
      offset += page.length
    }

    const beyondLegacyScanCap = scannedCount > MEMORY_OWNER_TYPE_LEGACY_SCAN_CAP
    if (beyondLegacyScanCap) {
      logger.warn('Memory', 'auto_extract 跨窗扫描完毕仍未命中', {
        urlKey,
        scannedCount,
        legacyCap: MEMORY_OWNER_TYPE_LEGACY_SCAN_CAP
      })
    }
    return { item: null, beyondLegacyScanCap, scannedCount }
  }

  /**
   * 列出当前 owner 全部未软删的 auto_extract 摘录（Vault 徽标批量索引用）。
   * 单遍读全，禁止 `limit: 5000` 静默截断。
   */
  async listAutoExtractExcerpts(ownerId?: string): Promise<MemoryItem[]> {
    const resolvedOwnerId = ownerId ?? (await getCurrentOwnerId())
    const items = await this.listByOwnerExhaustive({
      type: 'text_excerpt',
      scanLabel: 'listAutoExtractExcerpts'
    })
    return items.filter(
      item =>
        item.ownerId === resolvedOwnerId &&
        item.type === 'text_excerpt' &&
        item.deletedAt == null &&
        item.payload.origin === 'auto_extract'
    )
  }

  /**
   * Upsert 自动提炼摘录：同 URL 已有 auto_extract 则更新正文/标题/updatedAt；否则新建。
   * 走 put 副作用（倒排）；embedding 由调用方调度。
   */
  async upsertAutoExtractExcerpt(input: {
    sourceUrl: string
    pageTitle: string
    summary: string
  }): Promise<{ item: MemoryItem; created: boolean }> {
    const summary = input.summary.trim()
    if (!summary) {
      throw new Error('upsertAutoExtractExcerpt 摘要为空')
    }
    const lookup = await this.findAutoExtractBySourceUrl(input.sourceUrl)
    const existing = lookup.item
    if (existing && existing.type === 'text_excerpt') {
      const updated: MemoryItem = {
        ...existing,
        payload: {
          ...existing.payload,
          selectedText: summary,
          pageTitle: input.pageTitle,
          origin: 'auto_extract'
        },
        updatedAt: new Date().toISOString()
      }
      const persisted = await this.put(updated)
      return { item: persisted, created: false }
    }

    // 不走 createTextExcerpt 去重（按正文）；auto_extract 以 URL+origin 唯一，与用户摘录并存
    const candidate = await this.buildTextExcerptItem({
      payload: {
        selectedText: summary,
        sourceUrl: input.sourceUrl,
        pageTitle: input.pageTitle,
        origin: 'auto_extract'
      }
    })
    const persisted = await this.put(candidate)
    return { item: persisted, created: true }
  }

  /**
   * 更新 clues.note（书签/摘录事后补注）。
   * 空字符串清除附注；会更新 updatedAt。
   * 书签双写由 application `MemoryItemService.updateNote` 编排；本方法仅写条目投影。
   * @param updatedAtIso 可选；与 annotation 双写共用同一时刻
   */
  async updateNote(id: string, note: string, updatedAtIso?: string): Promise<MemoryItem | null> {
    const ownerId = await getCurrentOwnerId()
    const existing = await this.getById(id, ownerId)
    if (!existing) {
      return null
    }

    const trimmed = note.trim()
    const nextClues = { ...existing.clues }
    if (trimmed) {
      nextClues.note = trimmed
    } else {
      delete nextClues.note
    }

    const updated: MemoryItem = {
      ...existing,
      clues: nextClues,
      updatedAt: updatedAtIso ?? new Date().toISOString()
    }

    return this.put(updated)
  }

  /**
   * 更新摘录（网页划重点 / 手动摘录）正式标题：clues.title + titleSource=user；更新 updatedAt。
   * 仅改 Yiveno 内标题，不动 payload.pageTitle 等原文证据；书签保持只读拒绝更新。
   * 倒排 token 随 put 增量更新。空标题拒绝（调用方应先校验）。
   */
  async updateTitle(id: string, title: string): Promise<MemoryItem | null> {
    const ownerId = await getCurrentOwnerId()
    const existing = await this.getById(id, ownerId)
    if (!existing || existing.type !== 'text_excerpt') {
      return null
    }

    const trimmed = title.trim()
    if (!trimmed) {
      return null
    }

    const updated: MemoryItem = {
      ...existing,
      clues: {
        ...existing.clues,
        title: trimmed.slice(0, 80),
        titleSource: 'user'
      },
      updatedAt: new Date().toISOString()
    }

    return this.put(updated)
  }

  /**
   * 断开 Bookmark 与 Chrome 书签 id 的链接（清探针文件夹前保留 Memory）。
   */
  async detachChromeBookmarkLink(id: string): Promise<MemoryItem | null> {
    const ownerId = await getCurrentOwnerId()
    const existing = await this.getById(id, ownerId)
    if (!existing || existing.type !== 'bookmark') {
      return null
    }
    if (!existing.payload.chromeBookmarkId?.trim()) {
      return existing
    }

    const payloadRest = { ...existing.payload }
    delete payloadRest.chromeBookmarkId
    delete payloadRest.parentFolderId
    const updated: MemoryItem = {
      ...existing,
      payload: payloadRest,
      updatedAt: new Date().toISOString()
    }
    return this.put(updated)
  }

  /**
   * DEV：回溯保存时刻（createdAt；书签同步 chromeCreatedAt）。
   * 不改 updatedAt（内容未变）；供 TTE 冷却手测。
   */
  async setSavedAtForDev(
    id: string,
    savedAtIso: string,
    ownerId?: string
  ): Promise<MemoryItem | null> {
    const resolvedOwnerId = ownerId ?? (await getCurrentOwnerId())
    const existing = await this.getById(id, resolvedOwnerId, { includeDeleted: true })
    if (!existing || existing.deletedAt != null) {
      return null
    }

    if (existing.type === 'bookmark') {
      const updated: MemoryItem = {
        ...existing,
        createdAt: savedAtIso,
        payload: {
          ...existing.payload,
          chromeCreatedAt: savedAtIso
        }
      }
      return this.put(updated)
    }

    const updated: MemoryItem = {
      ...existing,
      createdAt: savedAtIso
    }
    return this.put(updated)
  }

  /** 构造已软删的 MemoryItem 副本（摘录同步剥离原位锚点，剥离稀疏活跃索引键使 IDB 稀疏索引 100% 移除，免二次 Zod parse）。 */
  private buildSoftDeletedItem(existing: MemoryItem, nowIso: string): MemoryItem {
    const savedAt = existing.savedAt ?? resolveNormalizedSavedAt(existing)
    const normalizedNow = normalizeIsoDatetimeMs(nowIso)
    const { activeUpdatedAt: _dropAU, activeSavedAt: _dropAS, ...restExisting } = existing
    if (restExisting.type === 'text_excerpt') {
      const { anchor: _dropAnchor, ...restPayload } = restExisting.payload
      const dedupeSourceKey =
        restPayload.dedupeSourceKey ?? getTextExcerptSourceIdentity(restPayload)
      return {
        ...restExisting,
        payload: {
          ...restPayload,
          dedupeSourceKey
        },
        savedAt,
        deletedAt: normalizedNow,
        updatedAt: normalizedNow
      }
    }
    return {
      ...restExisting,
      savedAt,
      deletedAt: normalizedNow,
      updatedAt: normalizedNow
    }
  }

  /** 单次只读探测 owner 是否存在任意媒体 refs / 框选裁剪（无则跳过对应 readwrite 事务）。 */
  private async probeOwnerMediaAndRegionPreviews(
    ownerId: string,
    includeRegionPreviews: boolean
  ): Promise<{ hasMediaRefs: boolean; hasRegionPreviews: boolean }> {
    const stores = includeRegionPreviews
      ? [MEMORY_MEDIA_REF_STORE, MEMORY_REGION_PREVIEW_STORE]
      : [MEMORY_MEDIA_REF_STORE]
    return indexedDBManager.withTransaction(stores, 'readonly', async transaction => {
      const mediaCount = await requestToPromise(
        transaction
          .objectStore(MEMORY_MEDIA_REF_STORE)
          .index(MEMORY_MEDIA_REF_INDEX_BY_OWNER)
          .count(ownerId)
      )
      const regionCount = includeRegionPreviews
        ? await requestToPromise(
            transaction
              .objectStore(MEMORY_REGION_PREVIEW_STORE)
              .index(MEMORY_REGION_PREVIEW_INDEX_BY_OWNER)
              .count(ownerId)
          )
        : 0
      return {
        hasMediaRefs: typeof mediaCount === 'number' && mediaCount > 0,
        hasRegionPreviews: typeof regionCount === 'number' && regionCount > 0
      }
    })
  }

  /** 软删除 MemoryItem（摘录同步剥离原位锚点，避免墓碑残留；支持透传 existing 收口重复读）。 */
  async softDelete(id: string, options?: { existing?: MemoryItem }): Promise<MemoryItem | null> {
    const existing =
      options?.existing ??
      (await this.getById(id, await getCurrentOwnerId(), { includeDeleted: true }))
    if (!existing) {
      return null
    }
    const ownerId = existing.ownerId
    if (existing.deletedAt != null) {
      return existing
    }

    const now = new Date().toISOString()
    const deleted = this.buildSoftDeletedItem(existing, now)

    const persisted = await this.put(deleted, { previous: existing })
    // 软删即释放媒体（共享 blob 引用计数归零才物理删）
    await memoryMediaRepository.releaseMediaForMemoryItems(ownerId, [id])
    return persisted
  }

  /**
   * 批量软删 MemoryItem（分块 100–200 条，单事务读写 memory_items，批内 ownerId 只取一次）。
   * - 倒排：总量超 KEYWORD_INDEX_PUT_MANY_INCREMENTAL_MAX 走 markDirty 延后重建；小批 applyItemTokenDiffs 一把清；
   * - 媒体 / 框选裁剪：无数据时不开 readwrite 事务；有数据时整块批量清理；
   * - 书签墓碑（writeBookmarkTombstones=true）：先批量单次 RMW 写墓碑再软删，墓碑写失败则书签保持未删并记入 failedIds。
   */
  async softDeleteMany(
    ids: readonly string[],
    options: SoftDeleteManyOptions = {}
  ): Promise<SoftDeleteManyResult> {
    const uniqueIds = [...new Set(ids.map(id => id.trim()).filter(Boolean))]
    if (uniqueIds.length === 0) {
      return {
        deletedIds: [],
        notFoundIds: [],
        failedIds: [],
        newlyDeletedCount: 0,
        hasDeletedExcerpt: false,
        hasDeletedBookmark: false
      }
    }

    await this.ensureReady()
    const ownerId = options.ownerId ?? (await getCurrentOwnerId())
    const rawChunkSize = options.chunkSize ?? MEMORY_ITEM_SOFT_DELETE_BATCH_CHUNK_SIZE
    const chunkSize = Number.isFinite(rawChunkSize)
      ? Math.max(1, Math.min(MEMORY_ITEM_SOFT_DELETE_BATCH_CHUNK_SIZE, Math.trunc(rawChunkSize)))
      : MEMORY_ITEM_SOFT_DELETE_BATCH_CHUNK_SIZE
    const effectiveTotal = Math.max(uniqueIds.length, options.totalCountHint ?? 0)
    const useDirtyRebuild = effectiveTotal > KEYWORD_INDEX_PUT_MANY_INCREMENTAL_MAX
    const writeBookmarkTombstones = options.writeBookmarkTombstones === true
    const deleteRegionPreviews = options.deleteRegionPreviews === true

    const { hasMediaRefs, hasRegionPreviews } = await this.probeOwnerMediaAndRegionPreviews(
      ownerId,
      deleteRegionPreviews
    )

    const deletedIds: string[] = []
    const notFoundIds: string[] = []
    const failedIds: string[] = []
    let newlyDeletedCount = 0
    let hasDeletedExcerpt = false
    let hasDeletedBookmark = false
    const incrementalTokenDiffs: Array<{
      itemId: string
      previousTokens: string[]
      nextTokens: string[]
    }> = []

    type PendingDeleteEntry = { previous: MemoryItem; next: MemoryItem }
    type PendingBookmarkEntry = PendingDeleteEntry & { chromeBookmarkId: string }

    for (let offset = 0; offset < uniqueIds.length; offset += chunkSize) {
      const chunkIds = uniqueIds.slice(offset, offset + chunkSize)
      const now = new Date().toISOString()
      const chunkNewlyDeleted: PendingDeleteEntry[] = []
      const needsTombstoneBookmarks: PendingBookmarkEntry[] = []

      try {
        const chunkOutcome = await indexedDBManager.withTransaction(
          MEMORY_ITEM_STORE,
          'readwrite',
          async transaction => {
            const store = transaction.objectStore(MEMORY_ITEM_STORE)
            const raws = await Promise.all(chunkIds.map(id => requestToPromise(store.get(id))))
            const toPutNow: PendingDeleteEntry[] = []
            const chunkNotFound: string[] = []
            const chunkAlreadyDeleted: string[] = []
            const chunkBookmarks: PendingBookmarkEntry[] = []

            for (let i = 0; i < chunkIds.length; i += 1) {
              const id = chunkIds[i]!
              const existing = safeParseMemoryItem(raws[i])
              if (!existing || existing.ownerId !== ownerId) {
                chunkNotFound.push(id)
                continue
              }
              if (existing.deletedAt != null) {
                chunkAlreadyDeleted.push(id)
                continue
              }
              const next = this.buildSoftDeletedItem(existing, now)
              if (
                writeBookmarkTombstones &&
                existing.type === 'bookmark' &&
                existing.payload.chromeBookmarkId
              ) {
                chunkBookmarks.push({
                  previous: existing,
                  next,
                  chromeBookmarkId: existing.payload.chromeBookmarkId
                })
              } else {
                toPutNow.push({ previous: existing, next })
              }
            }

            if (toPutNow.length > 0) {
              await Promise.all(toPutNow.map(entry => requestToPromise(store.put(entry.next))))
            }

            return {
              toPutNow,
              chunkNotFound,
              chunkAlreadyDeleted,
              chunkBookmarks
            }
          }
        )

        notFoundIds.push(...chunkOutcome.chunkNotFound)
        deletedIds.push(...chunkOutcome.chunkAlreadyDeleted)
        chunkNewlyDeleted.push(...chunkOutcome.toPutNow)
        needsTombstoneBookmarks.push(...chunkOutcome.chunkBookmarks)
      } catch (error) {
        logger.warn('Memory', '批量软删整块事务失败，降级逐条处理', {
          ownerId,
          chunkSize: chunkIds.length,
          error: error instanceof Error ? error.message : String(error)
        })
        // 整块事务失败时回退逐条读改写，保证单条失败隔离不整块回滚
        for (const id of chunkIds) {
          try {
            const singleOutcome = await indexedDBManager.withTransaction(
              MEMORY_ITEM_STORE,
              'readwrite',
              async transaction => {
                const store = transaction.objectStore(MEMORY_ITEM_STORE)
                const existing = safeParseMemoryItem(await requestToPromise(store.get(id)))
                if (!existing || existing.ownerId !== ownerId) {
                  return { status: 'not_found' as const }
                }
                if (existing.deletedAt != null) {
                  return { status: 'already_deleted' as const }
                }
                const next = this.buildSoftDeletedItem(existing, now)
                if (
                  writeBookmarkTombstones &&
                  existing.type === 'bookmark' &&
                  existing.payload.chromeBookmarkId
                ) {
                  return {
                    status: 'bookmark' as const,
                    entry: {
                      previous: existing,
                      next,
                      chromeBookmarkId: existing.payload.chromeBookmarkId
                    }
                  }
                }
                await requestToPromise(store.put(next))
                return { status: 'deleted' as const, entry: { previous: existing, next } }
              }
            )
            if (singleOutcome.status === 'not_found') {
              notFoundIds.push(id)
            } else if (singleOutcome.status === 'already_deleted') {
              deletedIds.push(id)
            } else if (singleOutcome.status === 'bookmark') {
              needsTombstoneBookmarks.push(singleOutcome.entry)
            } else {
              chunkNewlyDeleted.push(singleOutcome.entry)
            }
          } catch (singleError) {
            logger.warn('Memory', '批量软删单条回退失败', {
              ownerId,
              id,
              error: singleError instanceof Error ? singleError.message : String(singleError)
            })
            failedIds.push(id)
          }
        }
      }

      // 书签：先批量单次 RMW 写墓碑，成功后再单事务批量软删；墓碑写失败绝不软删
      if (needsTombstoneBookmarks.length > 0) {
        let tombstoneOk = false
        try {
          await addChromeBookmarkDeleteTombstones(
            needsTombstoneBookmarks.map(entry => entry.chromeBookmarkId),
            ownerId
          )
          tombstoneOk = true
        } catch (error) {
          logger.warn('Memory', '批量软删书签墓碑写入失败，跳过软删', {
            ownerId,
            count: needsTombstoneBookmarks.length,
            error: error instanceof Error ? error.message : String(error)
          })
          for (const entry of needsTombstoneBookmarks) {
            failedIds.push(entry.next.id)
          }
        }

        if (tombstoneOk) {
          try {
            await indexedDBManager.withTransaction(
              MEMORY_ITEM_STORE,
              'readwrite',
              async transaction => {
                const store = transaction.objectStore(MEMORY_ITEM_STORE)
                await Promise.all(
                  needsTombstoneBookmarks.map(entry => requestToPromise(store.put(entry.next)))
                )
              }
            )
            chunkNewlyDeleted.push(...needsTombstoneBookmarks)
          } catch (error) {
            logger.warn('Memory', '批量软删书签整块写入失败，降级逐条写入', {
              ownerId,
              count: needsTombstoneBookmarks.length,
              error: error instanceof Error ? error.message : String(error)
            })
            for (const entry of needsTombstoneBookmarks) {
              try {
                await indexedDBManager.withTransaction(
                  MEMORY_ITEM_STORE,
                  'readwrite',
                  async transaction => {
                    await requestToPromise(
                      transaction.objectStore(MEMORY_ITEM_STORE).put(entry.next)
                    )
                  }
                )
                chunkNewlyDeleted.push(entry)
              } catch (singleError) {
                logger.warn('Memory', '批量软删单条书签写入失败', {
                  ownerId,
                  id: entry.next.id,
                  error: singleError instanceof Error ? singleError.message : String(singleError)
                })
                failedIds.push(entry.next.id)
              }
            }
          }
        }
      }

      if (chunkNewlyDeleted.length > 0) {
        const chunkNewlyDeletedIds: string[] = []
        for (const entry of chunkNewlyDeleted) {
          deletedIds.push(entry.next.id)
          chunkNewlyDeletedIds.push(entry.next.id)
          newlyDeletedCount += 1
          if (entry.next.type === 'text_excerpt') {
            hasDeletedExcerpt = true
          } else if (entry.next.type === 'bookmark') {
            hasDeletedBookmark = true
          }
          if (!useDirtyRebuild) {
            const previousTokens = extractDocumentIndexTokens(entry.previous)
            if (previousTokens.length > 0) {
              incrementalTokenDiffs.push({
                itemId: entry.previous.id,
                previousTokens,
                nextTokens: []
              })
            }
          }
        }

        if (hasMediaRefs) {
          await memoryMediaRepository.releaseMediaForMemoryItems(ownerId, chunkNewlyDeletedIds)
        }
        if (hasRegionPreviews) {
          try {
            await regionPreviewRepository.deleteManyByMemoryItemIds(chunkNewlyDeletedIds, ownerId)
          } catch (error) {
            logger.warn('RegionPreview', '批量删除条目后清框选裁剪失败', error)
          }
        }
      }
    }

    if (newlyDeletedCount > 0) {
      bumpMemoryUrlRevision()
      reconcilePendingVaultPurgeAfterOwnerWrite(ownerId)

      try {
        if (useDirtyRebuild) {
          await keywordIndexRepository.markDirty(ownerId)
        } else if (incrementalTokenDiffs.length > 0) {
          const applied = await keywordIndexRepository.applyItemTokenDiffs({
            ownerId,
            diffs: incrementalTokenDiffs
          })
          if (!applied.applied) {
            await keywordIndexRepository.markDirty(ownerId)
          }
        }
      } catch (error) {
        logger.warn('Memory', '批量软删倒排索引更新失败（标 dirty 待重建）', {
          ownerId,
          newlyDeletedCount,
          error: error instanceof Error ? error.message : String(error)
        })
        try {
          await keywordIndexRepository.markDirty(ownerId)
        } catch {
          // best effort
        }
      }
    }

    return {
      deletedIds,
      notFoundIds,
      failedIds,
      newlyDeletedCount,
      hasDeletedExcerpt,
      hasDeletedBookmark
    }
  }

  /**
   * 记录用户打开 MemoryItem。
   * 只更新 openCount / lastOpenedAt，不改 updatedAt（打开 ≠ 内容变更）。
   */
  async recordOpen(id: string, openedAt = new Date().toISOString()): Promise<MemoryItem | null> {
    const ownerId = await getCurrentOwnerId()
    const existing = await this.getById(id, ownerId)
    if (!existing) {
      return null
    }

    const next: MemoryItem = {
      ...existing,
      clues: {
        ...existing.clues,
        openCount: existing.clues.openCount + 1,
        lastOpenedAt: openedAt
      }
    }

    return this.put(next)
  }

  /**
   * 记录 Recall settled 正例（§7.2）。
   * 只更新 settledCount / lastSettledAt，不改 updatedAt（结算 ≠ 内容变更）。
   */
  async recordSettle(id: string, settledAt = new Date().toISOString()): Promise<MemoryItem | null> {
    const ownerId = await getCurrentOwnerId()
    const existing = await this.getById(id, ownerId)
    if (!existing) {
      return null
    }

    const next: MemoryItem = {
      ...existing,
      clues: {
        ...existing.clues,
        settledCount: (existing.clues.settledCount ?? 0) + 1,
        lastSettledAt: settledAt
      }
    }

    return this.put(next)
  }

  /**
   * 批量记录否定反馈（「都不是这些」）。
   * 只更新 dismissCount / lastDismissedAt，不改 updatedAt。
   */
  async recordDismiss(ids: string[], dismissedAt = new Date().toISOString()): Promise<number> {
    const uniqueIds = [...new Set(ids.map(id => id.trim()).filter(Boolean))]
    if (uniqueIds.length === 0) {
      return 0
    }

    const ownerId = await getCurrentOwnerId()
    let updated = 0
    for (const id of uniqueIds) {
      const existing = await this.getById(id, ownerId)
      if (!existing) {
        continue
      }
      const next: MemoryItem = {
        ...existing,
        clues: {
          ...existing.clues,
          dismissCount: (existing.clues.dismissCount ?? 0) + 1,
          lastDismissedAt: dismissedAt
        }
      }
      await this.put(next)
      updated += 1
    }
    return updated
  }

  /**
   * 按 Chrome 书签 ID 软删除全部匹配的 Bookmark MemoryItem。
   * 索引非唯一时可能残留多行（种库+同步叠写）；只删一条会留下脏 URL。
   */
  async softDeleteByChromeBookmarkId(chromeBookmarkId: string): Promise<MemoryItem | null> {
    await this.ensureReady()
    const ownerId = await getCurrentOwnerId()
    const matches = await indexedDBManager.withTransaction(
      MEMORY_ITEM_STORE,
      'readonly',
      async transaction => {
        const index = transaction
          .objectStore(MEMORY_ITEM_STORE)
          .index(MEMORY_ITEM_INDEX_BY_OWNER_CHROME_BOOKMARK)
        const raws = await requestToPromise(index.getAll([ownerId, chromeBookmarkId]))
        const list = Array.isArray(raws) ? raws : raws == null ? [] : [raws]
        return list
          .map(raw => safeParseMemoryItem(raw))
          .filter((item): item is MemoryItem => {
            return (
              item != null &&
              item.ownerId === ownerId &&
              item.deletedAt == null &&
              item.type === 'bookmark'
            )
          })
      }
    )
    if (matches.length === 0) {
      return null
    }
    let last: MemoryItem | null = null
    for (const item of matches) {
      last = await this.softDelete(item.id)
    }
    return last
  }

  /**
   * 单事务单游标全量读当前 owner 未软删条目（每行只 safeParse 一次）。
   * 走 `owner_updated` / `owner_type_updated`；支持 type / sort / query（与 listByOwner 同口径）。
   */
  async listAllActiveByOwner(
    options: {
      type?: SupportedMemoryItemType
      sort?: ListMemoryItemsSort
      query?: string
    } = {}
  ): Promise<MemoryItem[]> {
    await this.ensureReady()
    const ownerId = await getCurrentOwnerId()
    const cursorDirection = options.sort === 'oldest' ? 'next' : 'prev'
    const normalizedQuery = options.query ? normalizeRecallText(options.query) : ''

    return indexedDBManager.withTransaction(
      [MEMORY_ITEM_STORE, ACTIVE_INDEX_BACKFILL_META_STORE],
      'readonly',
      async transaction => {
        const store = transaction.objectStore(MEMORY_ITEM_STORE)
        const activeIndexName = options.type
          ? MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_UPDATED
          : MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_UPDATED
        const useActiveIndex = await isActiveSparseIndexReadyInTx(
          transaction,
          store,
          ownerId,
          activeIndexName
        )
        const indexName = useActiveIndex
          ? activeIndexName
          : options.type
            ? MEMORY_ITEM_INDEX_BY_OWNER_TYPE_UPDATED
            : MEMORY_ITEM_INDEX_BY_OWNER_UPDATED
        const index = store.index(indexName)
        const lower = options.type ? [ownerId, options.type, ''] : [ownerId, '']
        const upper = options.type ? [ownerId, options.type, '\uffff'] : [ownerId, '\uffff']
        const range = IDBKeyRange.bound(lower, upper)

        const raws = await idbIndexGetAllValues(index, {
          query: range,
          direction: cursorDirection
        })
        const items: MemoryItem[] = []
        for (const raw of raws) {
          if (isRawMemoryRowSoftDeleted(raw)) {
            continue
          }
          const item = safeParseMemoryItem(raw)
          if (
            item &&
            item.deletedAt == null &&
            memoryItemMatchesVaultQuery(item, normalizedQuery)
          ) {
            items.push(item)
          }
        }
        return items
      }
    )
  }

  /**
   * 是否存在至少一条未软删有效条目（找到即停；解析失败行跳过）。
   * Recall 空库门禁用：避免全表 count 物化。
   */
  async hasAnyActiveByOwner(type?: SupportedMemoryItemType): Promise<boolean> {
    await this.ensureReady()
    const ownerId = await getCurrentOwnerId()

    return indexedDBManager.withTransaction(
      [MEMORY_ITEM_STORE, ACTIVE_INDEX_BACKFILL_META_STORE],
      'readonly',
      async transaction => {
        const store = transaction.objectStore(MEMORY_ITEM_STORE)
        const activeIndexName = type
          ? MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_UPDATED
          : MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_UPDATED
        const useActiveIndex = await isActiveSparseIndexReadyInTx(
          transaction,
          store,
          ownerId,
          activeIndexName
        )
        const indexName = useActiveIndex
          ? activeIndexName
          : type
            ? MEMORY_ITEM_INDEX_BY_OWNER_TYPE_UPDATED
            : MEMORY_ITEM_INDEX_BY_OWNER_UPDATED
        const index = store.index(indexName)
        const lower = type ? [ownerId, type, ''] : [ownerId, '']
        const upper = type ? [ownerId, type, '\uffff'] : [ownerId, '\uffff']
        const range = IDBKeyRange.bound(lower, upper)

        if (useActiveIndex) {
          const first = await idbIndexGetAllValues(index, {
            query: range,
            direction: 'prev',
            count: 1
          })
          for (const raw of first) {
            const item = safeParseMemoryItem(raw)
            if (item && item.deletedAt == null) {
              return true
            }
          }
          if (first.length === 0) {
            return false
          }
        }

        // 按批取 200，命中即停（避免软删行占满单次 count:1）
        const BATCH = 200
        let fetched = 0
        // 无原生续读游标时：整段批读后扫描；大库仍优于逐行 IPC
        const raws = await idbIndexGetAllValues(index, {
          query: range,
          direction: 'prev',
          count: BATCH
        })
        for (const raw of raws) {
          fetched += 1
          if (isRawMemoryRowSoftDeleted(raw)) {
            continue
          }
          const item = safeParseMemoryItem(raw)
          if (item && item.deletedAt == null) {
            return true
          }
        }
        if (fetched < BATCH) {
          return false
        }
        // 首批全是软删：再拉全量扫（罕见）
        const rest = await idbIndexGetAllValues(index, { query: range, direction: 'prev' })
        for (const raw of rest) {
          if (isRawMemoryRowSoftDeleted(raw)) {
            continue
          }
          const item = safeParseMemoryItem(raw)
          if (item && item.deletedAt == null) {
            return true
          }
        }
        return false
      }
    )
  }

  /**
   * 统计当前用户未删除的 MemoryItem 数量（可选 query，与 listByOwner 同一过滤）。
   * 游标计数，不物化全表数组；解析失败行不计数。
   */
  /** 读取指定 owner 的 savedAt 回填完成标记；未完成返回 null。 */
  async getSavedAtBackfillMeta(ownerId?: string): Promise<SavedAtBackfillMeta | null> {
    await this.ensureReady()
    const resolvedOwnerId = ownerId ?? (await getCurrentOwnerId())
    return indexedDBManager.withTransaction(
      SAVED_AT_BACKFILL_META_STORE,
      'readonly',
      async transaction => {
        if (!transaction.objectStoreNames.contains(SAVED_AT_BACKFILL_META_STORE)) {
          return null
        }
        const raw = await requestToPromise(
          transaction.objectStore(SAVED_AT_BACKFILL_META_STORE).get(resolvedOwnerId)
        )
        return parseSavedAtBackfillMeta(raw, resolvedOwnerId)
      }
    )
  }

  /** 判断指定 owner 的 savedAt 索引是否已完成回填并可放行新游标路径。 */
  async isSavedAtIndexReady(ownerId?: string): Promise<boolean> {
    return (await this.getSavedAtBackfillMeta(ownerId)) != null
  }

  /**
   * 应用层分批幂等回填存量 memory_items.savedAt，并在全部扫完后写入 meta 完成标记。
   * - 不改 updatedAt、不标脏倒排索引、不触发云同步；
   * - 中途失败不写 completedAt，下次重跑跳过已补写行（幂等）；
   * - 已完成时（force=false）单次 O(1) meta 读即返回。
   */
  async backfillSavedAtByOwner(
    options: SavedAtBackfillOptions = {}
  ): Promise<SavedAtBackfillResult> {
    await this.ensureReady()
    const resolvedOwnerId = options.ownerId ?? (await getCurrentOwnerId())
    const rawBatchSize = options.batchSize ?? SAVED_AT_BACKFILL_BATCH_SIZE
    const batchSize = Number.isFinite(rawBatchSize)
      ? Math.max(1, Math.trunc(rawBatchSize))
      : SAVED_AT_BACKFILL_BATCH_SIZE

    if (!options.force) {
      const existing = await this.getSavedAtBackfillMeta(resolvedOwnerId)
      if (existing) {
        return {
          ownerId: resolvedOwnerId,
          alreadyCompleted: true,
          scannedCount: 0,
          updatedCount: 0,
          batchCount: 0,
          completedAt: existing.completedAt
        }
      }
    }

    let lastUpdatedAt: string | null = null
    let lastId: string | null = null
    let totalScanned = 0
    let totalUpdated = 0
    let batchCount = 0

    for (;;) {
      const batch = await indexedDBManager.withTransaction(
        MEMORY_ITEM_STORE,
        'readwrite',
        async transaction => {
          const store = transaction.objectStore(MEMORY_ITEM_STORE)
          const index = store.index(MEMORY_ITEM_INDEX_BY_OWNER_UPDATED)
          const range =
            lastUpdatedAt == null
              ? IDBKeyRange.bound([resolvedOwnerId, ''], [resolvedOwnerId, '\uffff'])
              : IDBKeyRange.bound([resolvedOwnerId, lastUpdatedAt], [resolvedOwnerId, '\uffff'])

          let batchScanned = 0
          let batchUpdated = 0
          let nextLastUpdatedAt = lastUpdatedAt
          let nextLastId = lastId
          let exhausted = false

          await new Promise<void>((resolve, reject) => {
            const request = index.openCursor(range, 'next')
            request.onsuccess = () => {
              const cursor = request.result
              if (!cursor) {
                exhausted = true
                resolve()
                return
              }

              const key = cursor.key as unknown[]
              const entryUpdatedAt = String(key[1] ?? '')
              const entryId = String(cursor.primaryKey)

              if (
                lastUpdatedAt != null &&
                lastId != null &&
                entryUpdatedAt === lastUpdatedAt &&
                entryId <= lastId
              ) {
                cursor.continue()
                return
              }

              nextLastUpdatedAt = entryUpdatedAt
              nextLastId = entryId
              batchScanned += 1

              const finishStep = () => {
                if (batchScanned >= batchSize) {
                  resolve()
                  return
                }
                cursor.continue()
              }

              const item = safeParseMemoryItem(cursor.value)
              if (item) {
                const expectedSavedAt = resolveNormalizedSavedAt(item)
                if (item.savedAt !== expectedSavedAt) {
                  const next = normalizeMemoryItemForPersist(item)
                  batchUpdated += 1
                  const updateRequest = cursor.update(next)
                  updateRequest.onsuccess = () => finishStep()
                  updateRequest.onerror = () =>
                    reject(updateRequest.error ?? new Error('savedAt 回填 cursor.update 失败'))
                  return
                }
              }

              finishStep()
            }
            request.onerror = () => reject(request.error ?? new Error('savedAt 回填游标失败'))
          })

          return {
            batchScanned,
            batchUpdated,
            nextLastUpdatedAt,
            nextLastId,
            exhausted
          }
        }
      )

      lastUpdatedAt = batch.nextLastUpdatedAt
      lastId = batch.nextLastId
      totalScanned += batch.batchScanned
      totalUpdated += batch.batchUpdated
      if (batch.batchScanned > 0 || batchCount === 0) {
        batchCount += 1
      }

      const done = batch.exhausted || batch.batchScanned < batchSize
      if (options.onBatch) {
        await options.onBatch({
          scannedCount: totalScanned,
          updatedCount: totalUpdated,
          batchIndex: batchCount,
          done
        })
      }

      if (done) {
        break
      }
    }

    const completedAt = new Date().toISOString()
    const meta: SavedAtBackfillMeta = {
      ownerId: resolvedOwnerId,
      schemaVersion: SAVED_AT_BACKFILL_SCHEMA_VERSION,
      completedAt,
      updatedCount: totalUpdated,
      scannedCount: totalScanned
    }
    await indexedDBManager.withTransaction(
      SAVED_AT_BACKFILL_META_STORE,
      'readwrite',
      async transaction => {
        await requestToPromise(transaction.objectStore(SAVED_AT_BACKFILL_META_STORE).put(meta))
      }
    )

    logger.info('Memory', 'memory_items.savedAt 存量回填完成', {
      ownerId: resolvedOwnerId,
      scannedCount: totalScanned,
      updatedCount: totalUpdated,
      batchCount
    })

    return {
      ownerId: resolvedOwnerId,
      alreadyCompleted: false,
      scannedCount: totalScanned,
      updatedCount: totalUpdated,
      batchCount,
      completedAt
    }
  }

  /**
   * 按 savedAt keyset 游标分页读取（默认 (savedAt DESC, id DESC)，oldest 时 ASC）。
   * - 回填完成（saved_at_backfill_meta 存在）：走 by_owner_saved_at / by_owner_type_saved_at 索引游标，
   *   单页读 O(pageSize)，软删自动续读补齐，limit+1 探测 hasMore；
   * - 回填未完成：门控回退旧路径（全量读后按同口径 (savedAt, id) 排序 + keyset 切片），保证回填前后结果一致。
   */
  /** 读取指定 owner 的活条目稀疏索引回填完成标记；未完成返回 null。 */
  async getActiveIndexBackfillMeta(ownerId?: string): Promise<ActiveIndexBackfillMeta | null> {
    await this.ensureReady()
    const resolvedOwnerId = ownerId ?? (await getCurrentOwnerId())
    return indexedDBManager.withTransaction(
      ACTIVE_INDEX_BACKFILL_META_STORE,
      'readonly',
      async transaction => {
        if (!transaction.objectStoreNames.contains(ACTIVE_INDEX_BACKFILL_META_STORE)) {
          return null
        }
        const raw = await requestToPromise(
          transaction.objectStore(ACTIVE_INDEX_BACKFILL_META_STORE).get(resolvedOwnerId)
        )
        return parseActiveIndexBackfillMeta(raw, resolvedOwnerId)
      }
    )
  }

  /** 判断指定 owner 的活条目稀疏索引是否已完成回填并可放行。 */
  async isActiveIndexReady(ownerId?: string): Promise<boolean> {
    return (await this.getActiveIndexBackfillMeta(ownerId)) != null
  }

  /**
   * 应用层分批幂等回填存量 memory_items 活条目稀疏索引键（activeUpdatedAt / activeSavedAt），
   * 并在全部扫完后写入 active_index_backfill_meta 完成标记。
   * - 墓碑行若已缺省 activeUpdatedAt/activeSavedAt，跳过不跑 Zod、不写 cursor.update；
   * - 不改 updatedAt、不标脏倒排索引、不触发云同步；
   * - 已完成时（force=false）单次 O(1) meta 读即返回。
   */
  async backfillActiveIndexByOwner(
    options: ActiveIndexBackfillOptions = {}
  ): Promise<ActiveIndexBackfillResult> {
    await this.ensureReady()
    const resolvedOwnerId = options.ownerId ?? (await getCurrentOwnerId())
    const rawBatchSize = options.batchSize ?? ACTIVE_INDEX_BACKFILL_BATCH_SIZE
    const batchSize = Number.isFinite(rawBatchSize)
      ? Math.max(1, Math.trunc(rawBatchSize))
      : ACTIVE_INDEX_BACKFILL_BATCH_SIZE

    if (!options.force) {
      const existing = await this.getActiveIndexBackfillMeta(resolvedOwnerId)
      if (existing) {
        return {
          ownerId: resolvedOwnerId,
          alreadyCompleted: true,
          scannedCount: 0,
          updatedCount: 0,
          batchCount: 0,
          completedAt: existing.completedAt
        }
      }
    }

    let lastUpdatedAt: string | null = null
    let lastId: string | null = null
    let totalScanned = 0
    let totalUpdated = 0
    let batchCount = 0

    for (;;) {
      const batch = await indexedDBManager.withTransaction(
        MEMORY_ITEM_STORE,
        'readwrite',
        async transaction => {
          const store = transaction.objectStore(MEMORY_ITEM_STORE)
          const index = store.index(MEMORY_ITEM_INDEX_BY_OWNER_UPDATED)
          const range =
            lastUpdatedAt == null
              ? IDBKeyRange.bound([resolvedOwnerId, ''], [resolvedOwnerId, '\uffff'])
              : IDBKeyRange.bound([resolvedOwnerId, lastUpdatedAt], [resolvedOwnerId, '\uffff'])

          let batchScanned = 0
          let batchUpdated = 0
          let nextLastUpdatedAt = lastUpdatedAt
          let nextLastId = lastId
          let exhausted = false

          await new Promise<void>((resolve, reject) => {
            const request = index.openCursor(range, 'next')
            request.onsuccess = () => {
              const cursor = request.result
              if (!cursor) {
                exhausted = true
                resolve()
                return
              }

              const key = cursor.key as unknown[]
              const entryUpdatedAt = String(key[1] ?? '')
              const entryId = String(cursor.primaryKey)

              if (
                lastUpdatedAt != null &&
                lastId != null &&
                entryUpdatedAt === lastUpdatedAt &&
                entryId <= lastId
              ) {
                cursor.continue()
                return
              }

              nextLastUpdatedAt = entryUpdatedAt
              nextLastId = entryId
              batchScanned += 1

              const finishStep = () => {
                if (batchScanned >= batchSize) {
                  resolve()
                  return
                }
                cursor.continue()
              }

              const raw = cursor.value
              if (raw && typeof raw === 'object') {
                const bag = raw as Record<string, unknown>
                if (bag.deletedAt != null) {
                  // 墓碑行若已不含稀疏索引键，直接跳过（零 Zod、零写回）
                  if (bag.activeUpdatedAt === undefined && bag.activeSavedAt === undefined) {
                    finishStep()
                    return
                  }
                } else if (
                  typeof bag.activeUpdatedAt === 'string' &&
                  bag.activeUpdatedAt === bag.updatedAt &&
                  typeof bag.activeSavedAt === 'string' &&
                  bag.activeSavedAt === bag.savedAt
                ) {
                  // 活条目已具备匹配稀疏索引键，直接跳过
                  finishStep()
                  return
                }
              }

              const item = safeParseMemoryItem(raw)
              if (item) {
                const next = normalizeMemoryItemForPersist(item)
                const changed =
                  item.activeUpdatedAt !== next.activeUpdatedAt ||
                  item.activeSavedAt !== next.activeSavedAt ||
                  item.savedAt !== next.savedAt
                if (changed) {
                  batchUpdated += 1
                  const updateRequest = cursor.update(next)
                  updateRequest.onsuccess = () => finishStep()
                  updateRequest.onerror = () =>
                    reject(updateRequest.error ?? new Error('稀疏活跃索引回填 cursor.update 失败'))
                  return
                }
              }

              finishStep()
            }
            request.onerror = () => reject(request.error ?? new Error('稀疏活跃索引回填游标失败'))
          })

          return {
            batchScanned,
            batchUpdated,
            nextLastUpdatedAt,
            nextLastId,
            exhausted
          }
        }
      )

      lastUpdatedAt = batch.nextLastUpdatedAt
      lastId = batch.nextLastId
      totalScanned += batch.batchScanned
      totalUpdated += batch.batchUpdated
      if (batch.batchScanned > 0 || batchCount === 0) {
        batchCount += 1
      }

      const done = batch.exhausted || batch.batchScanned < batchSize
      if (options.onBatch) {
        await options.onBatch({
          scannedCount: totalScanned,
          updatedCount: totalUpdated,
          batchIndex: batchCount,
          done
        })
      }

      if (done) {
        break
      }
    }

    const completedAt = new Date().toISOString()
    const meta: ActiveIndexBackfillMeta = {
      ownerId: resolvedOwnerId,
      schemaVersion: ACTIVE_INDEX_BACKFILL_SCHEMA_VERSION,
      completedAt,
      updatedCount: totalUpdated,
      scannedCount: totalScanned
    }
    await indexedDBManager.withTransaction(
      ACTIVE_INDEX_BACKFILL_META_STORE,
      'readwrite',
      async transaction => {
        await requestToPromise(transaction.objectStore(ACTIVE_INDEX_BACKFILL_META_STORE).put(meta))
      }
    )

    logger.info('Memory', 'memory_items 活条目稀疏索引存量回填完成', {
      ownerId: resolvedOwnerId,
      scannedCount: totalScanned,
      updatedCount: totalUpdated,
      batchCount
    })

    return {
      ownerId: resolvedOwnerId,
      alreadyCompleted: false,
      scannedCount: totalScanned,
      updatedCount: totalUpdated,
      batchCount,
      completedAt
    }
  }

  async listPageBySavedAtCursor(
    options: ListPageBySavedAtCursorOptions = {}
  ): Promise<ListPageBySavedAtCursorResult> {
    await this.ensureReady()
    const ownerId = options.ownerId ?? (await getCurrentOwnerId())
    const rawLimit = options.limit ?? 100
    const limit = Number.isFinite(rawLimit)
      ? Math.max(0, Math.trunc(rawLimit))
      : rawLimit > 0
        ? Number.MAX_SAFE_INTEGER
        : 0
    if (limit === 0) {
      const [activeReady, savedAtReady] = await Promise.all([
        this.isActiveIndexReady(ownerId),
        this.isSavedAtIndexReady(ownerId)
      ])
      return {
        items: [],
        nextCursor: null,
        hasMore: false,
        usedSavedAtIndex: (!options.includeDeleted && activeReady) || savedAtReady
      }
    }

    const type = options.type
    const includeDeleted = options.includeDeleted ?? false
    const sort: ListMemoryItemsSort = options.sort ?? 'newest'
    const normalizedQuery = options.query ? normalizeRecallText(options.query) : ''
    const cursorSavedAt = options.cursor ? normalizeIsoDatetimeMs(options.cursor.savedAt) : null
    const cursorId = options.cursor?.id ?? null

    return indexedDBManager.withTransaction(
      [MEMORY_ITEM_STORE, SAVED_AT_BACKFILL_META_STORE, ACTIVE_INDEX_BACKFILL_META_STORE],
      'readonly',
      async transaction => {
        const store = transaction.objectStore(MEMORY_ITEM_STORE)
        const activeIndexName = type
          ? MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_SAVED_AT
          : MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_SAVED_AT
        const useActiveIndex =
          !includeDeleted &&
          (await isActiveSparseIndexReadyInTx(transaction, store, ownerId, activeIndexName))

        const savedAtIndexName = type
          ? MEMORY_ITEM_INDEX_BY_OWNER_TYPE_SAVED_AT
          : MEMORY_ITEM_INDEX_BY_OWNER_SAVED_AT

        let savedAtIndexReady = false
        if (
          !useActiveIndex &&
          store.indexNames.contains(savedAtIndexName) &&
          transaction.objectStoreNames.contains(SAVED_AT_BACKFILL_META_STORE)
        ) {
          const rawMeta = await requestToPromise(
            transaction.objectStore(SAVED_AT_BACKFILL_META_STORE).get(ownerId)
          )
          savedAtIndexReady = parseSavedAtBackfillMeta(rawMeta, ownerId) != null
        }

        if (useActiveIndex || savedAtIndexReady) {
          const index = store.index(useActiveIndex ? activeIndexName : savedAtIndexName)
          const direction: IDBCursorDirection = sort === 'oldest' ? 'next' : 'prev'
          let lower: unknown[]
          let upper: unknown[]
          if (cursorSavedAt == null) {
            lower = type ? [ownerId, type, ''] : [ownerId, '']
            upper = type ? [ownerId, type, '\uffff'] : [ownerId, '\uffff']
          } else if (sort === 'oldest') {
            lower = type ? [ownerId, type, cursorSavedAt] : [ownerId, cursorSavedAt]
            upper = type ? [ownerId, type, '\uffff'] : [ownerId, '\uffff']
          } else {
            lower = type ? [ownerId, type, ''] : [ownerId, '']
            upper = type ? [ownerId, type, cursorSavedAt] : [ownerId, cursorSavedAt]
          }
          const range = IDBKeyRange.bound(lower, upper, false, false)

          const collected: MemoryItem[] = []
          await new Promise<void>((resolve, reject) => {
            const request = index.openCursor(range, direction)
            request.onsuccess = () => {
              const idbCursor = request.result
              if (!idbCursor) {
                resolve()
                return
              }

              const key = idbCursor.key as unknown[]
              const entrySavedAt = String(key[key.length - 1] ?? '')
              const entryId = String(idbCursor.primaryKey)

              if (cursorSavedAt != null && cursorId != null && entrySavedAt === cursorSavedAt) {
                const alreadySeen = sort === 'oldest' ? entryId <= cursorId : entryId >= cursorId
                if (alreadySeen) {
                  idbCursor.continue()
                  return
                }
              }

              if (!includeDeleted && isRawMemoryRowSoftDeleted(idbCursor.value)) {
                idbCursor.continue()
                return
              }

              const item = safeParseMemoryItem(idbCursor.value)
              if (
                item &&
                (includeDeleted || item.deletedAt == null) &&
                memoryItemMatchesVaultQuery(item, normalizedQuery)
              ) {
                collected.push(item)
                if (collected.length > limit) {
                  resolve()
                  return
                }
              }

              idbCursor.continue()
            }
            request.onerror = () =>
              reject(request.error ?? new Error('IndexedDB savedAt 游标读取失败'))
          })

          const hasMore = collected.length > limit
          const items = hasMore ? collected.slice(0, limit) : collected
          const last = items[items.length - 1]
          const nextCursor: MemoryItemSavedAtCursor | null =
            hasMore && last ? { savedAt: resolveNormalizedSavedAt(last), id: last.id } : null

          return {
            items,
            nextCursor,
            hasMore,
            usedSavedAtIndex: true
          }
        }

        // 门控回退旧路径：按 by_owner_updated 读全量 → 同口径 (savedAt, id) 排序 + keyset 切片
        const fallbackIndexName = type
          ? MEMORY_ITEM_INDEX_BY_OWNER_TYPE_UPDATED
          : MEMORY_ITEM_INDEX_BY_OWNER_UPDATED
        const fallbackIndex = store.index(fallbackIndexName)
        const lower = type ? [ownerId, type, ''] : [ownerId, '']
        const upper = type ? [ownerId, type, '\uffff'] : [ownerId, '\uffff']
        const raws = await idbIndexGetAllValues(fallbackIndex, {
          query: IDBKeyRange.bound(lower, upper),
          direction: 'next'
        })

        const entries: Array<{ item: MemoryItem; savedAt: string }> = []
        for (const raw of raws) {
          if (!includeDeleted && isRawMemoryRowSoftDeleted(raw)) {
            continue
          }
          const item = safeParseMemoryItem(raw)
          if (
            item &&
            (includeDeleted || item.deletedAt == null) &&
            memoryItemMatchesVaultQuery(item, normalizedQuery)
          ) {
            entries.push({ item, savedAt: resolveNormalizedSavedAt(item) })
          }
        }

        entries.sort((left, right) => {
          const timeCmp = compareIdbString(left.savedAt, right.savedAt)
          const cmp = timeCmp !== 0 ? timeCmp : compareIdbString(left.item.id, right.item.id)
          return sort === 'oldest' ? cmp : -cmp
        })

        const filtered =
          cursorSavedAt != null && cursorId != null
            ? entries.filter(entry => {
                const timeCmp = compareIdbString(entry.savedAt, cursorSavedAt)
                const cmp = timeCmp !== 0 ? timeCmp : compareIdbString(entry.item.id, cursorId)
                return sort === 'oldest' ? cmp > 0 : cmp < 0
              })
            : entries

        const hasMore = filtered.length > limit
        const pageEntries = hasMore ? filtered.slice(0, limit) : filtered
        const lastEntry = pageEntries[pageEntries.length - 1]
        const nextCursor: MemoryItemSavedAtCursor | null =
          hasMore && lastEntry ? { savedAt: lastEntry.savedAt, id: lastEntry.item.id } : null

        return {
          items: pageEntries.map(entry => entry.item),
          nextCursor,
          hasMore,
          usedSavedAtIndex: false
        }
      }
    )
  }

  /**
   * 轻量活跃计数（单次批读 + 轻量字段校验，不跑全行 Zod、避免逐行游标 IPC；排除软删与损坏行）。
   * 供全部 tab / 分类 tab 顶栏计数使用。
   */
  async countActiveByOwnerLightweight(
    options: { ownerId?: string; type?: SupportedMemoryItemType } = {}
  ): Promise<number> {
    await this.ensureReady()
    const ownerId = options.ownerId ?? (await getCurrentOwnerId())
    const type = options.type

    return indexedDBManager.withTransaction(
      [MEMORY_ITEM_STORE, ACTIVE_INDEX_BACKFILL_META_STORE],
      'readonly',
      async transaction => {
        const store = transaction.objectStore(MEMORY_ITEM_STORE)
        const activeIndexName = type
          ? MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_UPDATED
          : MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_UPDATED
        if (await isActiveSparseIndexReadyInTx(transaction, store, ownerId, activeIndexName)) {
          const activeRange = type
            ? IDBKeyRange.bound([ownerId, type, ''], [ownerId, type, '\uffff'])
            : IDBKeyRange.bound([ownerId, ''], [ownerId, '\uffff'])
          const count = await requestToPromise(store.index(activeIndexName).count(activeRange))
          return typeof count === 'number' ? count : 0
        }

        const index = type
          ? store.index(MEMORY_ITEM_INDEX_BY_OWNER_TYPE_UPDATED)
          : store.index(MEMORY_ITEM_INDEX_BY_OWNER)
        const range = type
          ? IDBKeyRange.bound([ownerId, type, ''], [ownerId, type, '\uffff'])
          : IDBKeyRange.only(ownerId)

        const raws = await idbIndexGetAllValues(index, { query: range, direction: 'next' })
        let count = 0
        for (const raw of raws) {
          if (isLightweightActiveMemoryRow(raw, ownerId, type)) {
            count += 1
          }
        }
        return count
      }
    )
  }

  /**
   * 单次轻量扫描当前 owner 活跃条目的规范化主 URL 集合与计数（不跑全行 Zod）。
   * 稀疏索引就绪时走 by_owner_active_updated，0 墓碑反序列化；
   * 供全部 tab B 路互斥书签缓存与顶栏总数 / 可选摘录数共享，避免重复扫表。
   */
  async getActiveUrlAndCountSummaryLightweight(ownerId?: string): Promise<{
    activeMemoryUrls: Set<string>
    activeMemoryCount: number
    activeExcerptCount: number
  }> {
    await this.ensureReady()
    const resolvedOwnerId = ownerId ?? (await getCurrentOwnerId())

    return indexedDBManager.withTransaction(
      [MEMORY_ITEM_STORE, ACTIVE_INDEX_BACKFILL_META_STORE],
      'readonly',
      async transaction => {
        const store = transaction.objectStore(MEMORY_ITEM_STORE)
        const useActiveIndex = await isActiveSparseIndexReadyInTx(
          transaction,
          store,
          resolvedOwnerId,
          MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_UPDATED
        )
        const index = useActiveIndex
          ? store.index(MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_UPDATED)
          : store.index(MEMORY_ITEM_INDEX_BY_OWNER)
        const query = useActiveIndex
          ? IDBKeyRange.bound([resolvedOwnerId, ''], [resolvedOwnerId, '\uffff'])
          : IDBKeyRange.only(resolvedOwnerId)
        const raws = await idbIndexGetAllValues(index, {
          query,
          direction: 'next'
        })

        const activeMemoryUrls = new Set<string>()
        let activeMemoryCount = 0
        let activeExcerptCount = 0

        for (const raw of raws) {
          if (!isLightweightActiveMemoryRow(raw, resolvedOwnerId)) {
            continue
          }
          const record = raw as Record<string, unknown>
          activeMemoryCount += 1
          if (record.type === 'text_excerpt') {
            activeExcerptCount += 1
          }
          const payload = record.payload
          if (payload && typeof payload === 'object') {
            const rawUrl =
              record.type === 'bookmark'
                ? (payload as Record<string, unknown>).url
                : (payload as Record<string, unknown>).sourceUrl
            if (typeof rawUrl === 'string' && rawUrl.length > 0) {
              const normalized = normalizeBookmarkSyncUrl(rawUrl)
              if (normalized) {
                activeMemoryUrls.add(normalized)
              }
            }
          }
        }

        return {
          activeMemoryUrls,
          activeMemoryCount,
          activeExcerptCount
        }
      }
    )
  }

  /**
   * 按 savedAt keyset 游标轻量分页返回活跃摘录 ID（供全部/摘录 tab 批量全选，不跑全行 Zod）。
   * 稀疏索引就绪优先走 by_owner_type_active_saved_at（0 墓碑）；否则回退 by_owner_type_saved_at / by_owner_type_updated。
   */
  async listActiveExcerptIdsPageBySavedAtCursor(
    options: {
      ownerId?: string
      limit?: number
      cursor?: MemoryItemSavedAtCursor | null
      sort?: ListMemoryItemsSort
    } = {}
  ): Promise<{
    ids: string[]
    nextCursor: MemoryItemSavedAtCursor | null
    hasMore: boolean
    usedSavedAtIndex: boolean
  }> {
    await this.ensureReady()
    const ownerId = options.ownerId ?? (await getCurrentOwnerId())
    const rawLimit = options.limit ?? 2000
    const limit = Number.isFinite(rawLimit)
      ? Math.max(0, Math.trunc(rawLimit))
      : rawLimit > 0
        ? Number.MAX_SAFE_INTEGER
        : 0
    if (limit === 0) {
      const [activeReady, savedAtReady] = await Promise.all([
        this.isActiveIndexReady(ownerId),
        this.isSavedAtIndexReady(ownerId)
      ])
      return {
        ids: [],
        nextCursor: null,
        hasMore: false,
        usedSavedAtIndex: activeReady || savedAtReady
      }
    }

    const sort: ListMemoryItemsSort = options.sort ?? 'newest'
    const cursorSavedAt = options.cursor ? normalizeIsoDatetimeMs(options.cursor.savedAt) : null
    const cursorId = options.cursor?.id ?? null

    return indexedDBManager.withTransaction(
      [MEMORY_ITEM_STORE, SAVED_AT_BACKFILL_META_STORE, ACTIVE_INDEX_BACKFILL_META_STORE],
      'readonly',
      async transaction => {
        const store = transaction.objectStore(MEMORY_ITEM_STORE)
        const useActiveIndex = await isActiveSparseIndexReadyInTx(
          transaction,
          store,
          ownerId,
          MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_SAVED_AT
        )
        let savedAtIndexReady = false
        if (
          !useActiveIndex &&
          store.indexNames.contains(MEMORY_ITEM_INDEX_BY_OWNER_TYPE_SAVED_AT) &&
          transaction.objectStoreNames.contains(SAVED_AT_BACKFILL_META_STORE)
        ) {
          const rawMeta = await requestToPromise(
            transaction.objectStore(SAVED_AT_BACKFILL_META_STORE).get(ownerId)
          )
          savedAtIndexReady = parseSavedAtBackfillMeta(rawMeta, ownerId) != null
        }

        if (useActiveIndex || savedAtIndexReady) {
          const index = store.index(
            useActiveIndex
              ? MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_SAVED_AT
              : MEMORY_ITEM_INDEX_BY_OWNER_TYPE_SAVED_AT
          )
          const direction: IDBCursorDirection = sort === 'oldest' ? 'next' : 'prev'
          let lower: unknown[]
          let upper: unknown[]
          if (cursorSavedAt == null) {
            lower = [ownerId, 'text_excerpt', '']
            upper = [ownerId, 'text_excerpt', '\uffff']
          } else if (sort === 'oldest') {
            lower = [ownerId, 'text_excerpt', cursorSavedAt]
            upper = [ownerId, 'text_excerpt', '\uffff']
          } else {
            lower = [ownerId, 'text_excerpt', '']
            upper = [ownerId, 'text_excerpt', cursorSavedAt]
          }
          const range = IDBKeyRange.bound(lower, upper, false, false)

          const collected: Array<{ id: string; savedAt: string }> = []
          await new Promise<void>((resolve, reject) => {
            const request = index.openCursor(range, direction)
            request.onsuccess = () => {
              const idbCursor = request.result
              if (!idbCursor) {
                resolve()
                return
              }
              const key = idbCursor.key as unknown[]
              const entrySavedAt = String(key[2] ?? '')
              const entryId = String(idbCursor.primaryKey)

              if (cursorSavedAt != null && cursorId != null && entrySavedAt === cursorSavedAt) {
                const alreadySeen = sort === 'oldest' ? entryId <= cursorId : entryId >= cursorId
                if (alreadySeen) {
                  idbCursor.continue()
                  return
                }
              }

              if (isLightweightActiveMemoryRow(idbCursor.value, ownerId, 'text_excerpt')) {
                collected.push({ id: entryId, savedAt: entrySavedAt })
                if (collected.length > limit) {
                  resolve()
                  return
                }
              }
              idbCursor.continue()
            }
            request.onerror = () =>
              reject(request.error ?? new Error('IndexedDB 摘录 ID 游标读取失败'))
          })

          const hasMore = collected.length > limit
          const page = hasMore ? collected.slice(0, limit) : collected
          const last = page[page.length - 1]
          return {
            ids: page.map(entry => entry.id),
            nextCursor: hasMore && last ? { savedAt: last.savedAt, id: last.id } : null,
            hasMore,
            usedSavedAtIndex: true
          }
        }

        // 门控回退路径：按 by_owner_type_updated 读全量 → 同口径 (savedAt, id) 排序 + keyset 切片
        const fallbackIndex = store.index(MEMORY_ITEM_INDEX_BY_OWNER_TYPE_UPDATED)
        const raws = await idbIndexGetAllValues(fallbackIndex, {
          query: IDBKeyRange.bound(
            [ownerId, 'text_excerpt', ''],
            [ownerId, 'text_excerpt', '\uffff']
          ),
          direction: 'next'
        })

        const entries: Array<{ id: string; savedAt: string }> = []
        for (const raw of raws) {
          if (!isLightweightActiveMemoryRow(raw, ownerId, 'text_excerpt')) {
            continue
          }
          const record = raw as Record<string, unknown>
          const id = String(record.id)
          const rawSavedAt =
            typeof record.savedAt === 'string' && record.savedAt.length > 0
              ? record.savedAt
              : typeof record.createdAt === 'string'
                ? record.createdAt
                : ''
          entries.push({ id, savedAt: normalizeIsoDatetimeMs(rawSavedAt) })
        }

        entries.sort((left, right) => {
          const timeCmp = compareIdbString(left.savedAt, right.savedAt)
          const cmp = timeCmp !== 0 ? timeCmp : compareIdbString(left.id, right.id)
          return sort === 'oldest' ? cmp : -cmp
        })

        const filtered =
          cursorSavedAt != null && cursorId != null
            ? entries.filter(entry => {
                const timeCmp = compareIdbString(entry.savedAt, cursorSavedAt)
                const cmp = timeCmp !== 0 ? timeCmp : compareIdbString(entry.id, cursorId)
                return sort === 'oldest' ? cmp > 0 : cmp < 0
              })
            : entries

        const hasMore = filtered.length > limit
        const page = hasMore ? filtered.slice(0, limit) : filtered
        const last = page[page.length - 1]
        return {
          ids: page.map(entry => entry.id),
          nextCursor: hasMore && last ? { savedAt: last.savedAt, id: last.id } : null,
          hasMore,
          usedSavedAtIndex: false
        }
      }
    )
  }

  async countActiveByOwner(type?: SupportedMemoryItemType, query?: string): Promise<number> {
    await this.ensureReady()
    const ownerId = await getCurrentOwnerId()
    const normalizedQuery = query ? normalizeRecallText(query) : ''

    return indexedDBManager.withTransaction(
      [MEMORY_ITEM_STORE, ACTIVE_INDEX_BACKFILL_META_STORE],
      'readonly',
      async transaction => {
        const store = transaction.objectStore(MEMORY_ITEM_STORE)
        const activeIndexName = type
          ? MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_UPDATED
          : MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_UPDATED
        const useActiveIndex = await isActiveSparseIndexReadyInTx(
          transaction,
          store,
          ownerId,
          activeIndexName
        )
        const lower = type ? [ownerId, type, ''] : [ownerId, '']
        const upper = type ? [ownerId, type, '\uffff'] : [ownerId, '\uffff']
        const range = IDBKeyRange.bound(lower, upper)

        if (!normalizedQuery) {
          if (useActiveIndex) {
            const count = await requestToPromise(store.index(activeIndexName).count(range))
            return typeof count === 'number' ? count : 0
          }
          // 稀疏索引未就绪兜底：单次批读 + 轻量校验，零全行 Zod
          const fallbackIndex = type
            ? store.index(MEMORY_ITEM_INDEX_BY_OWNER_TYPE_UPDATED)
            : store.index(MEMORY_ITEM_INDEX_BY_OWNER)
          const fallbackRange = type ? range : IDBKeyRange.only(ownerId)
          const raws = await idbIndexGetAllValues(fallbackIndex, {
            query: fallbackRange,
            direction: 'next'
          })
          let count = 0
          for (const raw of raws) {
            if (isLightweightActiveMemoryRow(raw, ownerId, type)) {
              count += 1
            }
          }
          return count
        }

        const indexName = useActiveIndex
          ? activeIndexName
          : type
            ? MEMORY_ITEM_INDEX_BY_OWNER_TYPE_UPDATED
            : MEMORY_ITEM_INDEX_BY_OWNER_UPDATED
        const index = store.index(indexName)

        let count = 0
        await new Promise<void>((resolve, reject) => {
          const request = index.openCursor(range)
          request.onsuccess = () => {
            const cursor = request.result
            if (!cursor) {
              resolve()
              return
            }
            if (isRawMemoryRowSoftDeleted(cursor.value)) {
              cursor.continue()
              return
            }
            const item = safeParseMemoryItem(cursor.value)
            if (
              item &&
              item.deletedAt == null &&
              memoryItemMatchesVaultQuery(item, normalizedQuery)
            ) {
              count += 1
            }
            cursor.continue()
          }
          request.onerror = () => reject(request.error ?? new Error('IndexedDB 游标读取失败'))
        })
        return count
      }
    )
  }

  /**
   * 扫描全库，按 ownerId 汇总条数（含软删计入 total；active 为未软删）。
   * 供孤儿桶盘点：保留集外的 owner 即历史换号残留。
   */
  async listOwnerBucketSummaries(): Promise<
    Array<{
      ownerId: string
      /** 未软删条数 */
      activeCount: number
      /** 含软删总条数 */
      totalCount: number
    }>
  > {
    await this.ensureReady()

    return indexedDBManager.withTransaction(MEMORY_ITEM_STORE, 'readonly', async transaction => {
      const store = transaction.objectStore(MEMORY_ITEM_STORE)
      const tallies = new Map<string, { activeCount: number; totalCount: number }>()

      await new Promise<void>((resolve, reject) => {
        const request = store.openCursor()
        request.onsuccess = () => {
          const cursor = request.result
          if (!cursor) {
            resolve()
            return
          }
          const item = safeParseMemoryItem(cursor.value)
          if (item) {
            const prev = tallies.get(item.ownerId) ?? { activeCount: 0, totalCount: 0 }
            prev.totalCount += 1
            if (item.deletedAt == null) {
              prev.activeCount += 1
            }
            tallies.set(item.ownerId, prev)
          } else {
            // 损坏行：轻量读 ownerId，仍上报孤儿盘点（不全行 Zod）
            const raw = cursor.value
            if (raw && typeof raw === 'object') {
              const ownerId = (raw as { ownerId?: unknown }).ownerId
              if (typeof ownerId === 'string' && ownerId.length > 0) {
                const prev = tallies.get(ownerId) ?? { activeCount: 0, totalCount: 0 }
                prev.totalCount += 1
                tallies.set(ownerId, prev)
              }
            }
          }
          cursor.continue()
        }
        request.onerror = () => reject(request.error ?? new Error('IndexedDB 游标读取失败'))
      })

      return [...tallies.entries()].map(([ownerId, counts]) => ({
        ownerId,
        activeCount: counts.activeCount,
        totalCount: counts.totalCount
      }))
    })
  }

  /** 摘录去重 meta 表去重 ownerId（孤儿盘点；主键即 ownerId）。 */
  async listDistinctExcerptDedupeMetaOwnerIds(): Promise<string[]> {
    await this.ensureReady()
    return listDistinctOwnerIdsFromStore(EXCERPT_DEDUPE_META_STORE, { keyPathIsOwnerId: true })
  }

  /**
   * 列出指定 owner 下全部条目（含软删可选）。
   * 同步前 remap 时需按旧 localProfileId 扫描，故允许显式传入 ownerId。
   * 走 `by_owner_updated`（与增量水位查询同索引）。
   */
  async listAllByOwnerId(
    ownerId: string,
    options: { includeDeleted?: boolean } = {}
  ): Promise<MemoryItem[]> {
    await this.ensureReady()
    const includeDeleted = options.includeDeleted ?? false

    return indexedDBManager.withTransaction(
      [MEMORY_ITEM_STORE, ACTIVE_INDEX_BACKFILL_META_STORE],
      'readonly',
      async transaction => {
        const store = transaction.objectStore(MEMORY_ITEM_STORE)
        const useActiveIndex =
          !includeDeleted &&
          (await isActiveSparseIndexReadyInTx(
            transaction,
            store,
            ownerId,
            MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_UPDATED
          ))
        const index = store.index(
          useActiveIndex
            ? MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_UPDATED
            : MEMORY_ITEM_INDEX_BY_OWNER_UPDATED
        )
        const range = IDBKeyRange.bound([ownerId, ''], [ownerId, '\uffff'])
        const raws = await idbIndexGetAllValues(index, { query: range, direction: 'next' })
        const items: MemoryItem[] = []
        for (const raw of raws) {
          if (!includeDeleted && isRawMemoryRowSoftDeleted(raw)) {
            continue
          }
          const item = safeParseMemoryItem(raw)
          if (item && (includeDeleted || item.deletedAt == null)) {
            items.push(item)
          }
        }
        return items
      }
    )
  }

  /**
   * 按 `by_owner_updated`（不含墓碑且稀疏索引就绪时走 `by_owner_active_updated`）增量列出 `updatedAt >= 水位` 的条目。
   * 云同步 pending / 定时增量用；水位缺失时调用方应回退 {@link listAllByOwnerId}。
   */
  async listByOwnerUpdatedAfter(
    ownerId: string,
    updatedAfterInclusive: string,
    options: { includeDeleted?: boolean } = {}
  ): Promise<MemoryItem[]> {
    await this.ensureReady()
    const includeDeleted = options.includeDeleted ?? false

    return indexedDBManager.withTransaction(
      [MEMORY_ITEM_STORE, ACTIVE_INDEX_BACKFILL_META_STORE],
      'readonly',
      async transaction => {
        const store = transaction.objectStore(MEMORY_ITEM_STORE)
        const useActiveIndex =
          !includeDeleted &&
          (await isActiveSparseIndexReadyInTx(
            transaction,
            store,
            ownerId,
            MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_UPDATED
          ))
        const index = store.index(
          useActiveIndex
            ? MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_UPDATED
            : MEMORY_ITEM_INDEX_BY_OWNER_UPDATED
        )
        const range = IDBKeyRange.bound(
          [ownerId, updatedAfterInclusive],
          [ownerId, '\uffff'],
          false,
          false
        )
        const raws = await idbIndexGetAllValues(index, { query: range, direction: 'next' })
        const items: MemoryItem[] = []
        for (const raw of raws) {
          if (!includeDeleted && isRawMemoryRowSoftDeleted(raw)) {
            continue
          }
          const item = safeParseMemoryItem(raw)
          if (
            item &&
            item.updatedAt >= updatedAfterInclusive &&
            (includeDeleted || item.deletedAt == null)
          ) {
            items.push(item)
          }
        }
        return items
      }
    )
  }

  /**
   * 按 `by_owner_updated` 索引以 `(updatedAt ASC, id ASC)` 复合游标分页读取。
   * - 单页内存严格有界（O(limit)），不物化全表；
   * - 同 updatedAt 集群优先走 `continuePrimaryKey` 跳转，跨批零漏推；
   * - `limit + 1` 探测 `hasMore`。
   */
  async listPageByUpdatedAtCursor(
    options: ListPageByUpdatedAtCursorOptions
  ): Promise<ListPageByUpdatedAtCursorResult> {
    await this.ensureReady()
    const { ownerId } = options
    const rawLimit = options.limit ?? 200
    const limit = Number.isFinite(rawLimit)
      ? Math.max(0, Math.trunc(rawLimit))
      : rawLimit > 0
        ? Number.MAX_SAFE_INTEGER
        : 0
    if (limit === 0) {
      return { items: [], nextCursor: null, hasMore: false }
    }

    const includeDeleted = options.includeDeleted ?? true
    const syncableOnly = options.syncableOnly ?? false
    const cursor = options.cursor ?? null
    const lowerUpdatedAt = cursor ? cursor.updatedAt : (options.updatedAtGte ?? '')

    return indexedDBManager.withTransaction(MEMORY_ITEM_STORE, 'readonly', async transaction => {
      const store = transaction.objectStore(MEMORY_ITEM_STORE)
      const index = store.index(MEMORY_ITEM_INDEX_BY_OWNER_UPDATED)
      const range = IDBKeyRange.bound([ownerId, lowerUpdatedAt], [ownerId, '\uffff'], false, false)

      const collected: MemoryItem[] = []
      let triedPrimaryKeyJump = false

      await new Promise<void>((resolve, reject) => {
        const request = index.openCursor(range, 'next')
        request.onsuccess = () => {
          const idbCursor = request.result
          if (!idbCursor) {
            resolve()
            return
          }

          const key = idbCursor.key as unknown[]
          const entryUpdatedAt = String(key[1] ?? '')
          const entryId = String(idbCursor.primaryKey)

          if (cursor && entryUpdatedAt === cursor.updatedAt && entryId <= cursor.id) {
            if (
              !triedPrimaryKeyJump &&
              entryId < cursor.id &&
              typeof idbCursor.continuePrimaryKey === 'function'
            ) {
              triedPrimaryKeyJump = true
              try {
                idbCursor.continuePrimaryKey([ownerId, cursor.updatedAt], cursor.id)
                return
              } catch {
                // 环境不支持或键序边界时回退顺序 continue
              }
            }
            idbCursor.continue()
            return
          }

          if (!includeDeleted && isRawMemoryRowSoftDeleted(idbCursor.value)) {
            idbCursor.continue()
            return
          }

          const item = safeParseMemoryItem(idbCursor.value)
          if (
            item &&
            (includeDeleted || item.deletedAt == null) &&
            (!syncableOnly || isCloudSyncableMemoryItem(item))
          ) {
            collected.push(item)
            if (collected.length > limit) {
              resolve()
              return
            }
          }

          idbCursor.continue()
        }
        request.onerror = () =>
          reject(request.error ?? new Error('IndexedDB updatedAt 复合游标读取失败'))
      })

      const hasMore = collected.length > limit
      const items = hasMore ? collected.slice(0, limit) : collected
      const last = items[items.length - 1]
      const nextCursor: MemoryItemUpdatedAtCursor | null =
        hasMore && last ? { updatedAt: last.updatedAt, id: last.id } : null

      return { items, nextCursor, hasMore }
    })
  }

  /**
   * 轻量计数待推云同步面候选条数（游标计数，不物化数组、不跑全行 Zod）。
   * 与 `listPageByUpdatedAtCursor(syncableOnly: true, includeDeleted: true)` 及死信排除同口径，
   * 用于 push 进度段开段真实分母。
   */
  async countSyncablePushCandidates(options: {
    ownerId: string
    cursor?: MemoryItemUpdatedAtCursor | null
    updatedAtGte?: string
    pushDeadLetters?: Readonly<Record<string, { updatedAtAtFailure: string }>>
  }): Promise<number> {
    await this.ensureReady()
    const { ownerId } = options
    const cursor = options.cursor ?? null
    const lowerUpdatedAt = cursor ? cursor.updatedAt : (options.updatedAtGte ?? '')
    const deadLetters = options.pushDeadLetters

    return indexedDBManager.withTransaction(MEMORY_ITEM_STORE, 'readonly', async transaction => {
      const store = transaction.objectStore(MEMORY_ITEM_STORE)
      const index = store.index(MEMORY_ITEM_INDEX_BY_OWNER_UPDATED)
      const range = IDBKeyRange.bound([ownerId, lowerUpdatedAt], [ownerId, '\uffff'], false, false)

      let count = 0
      let triedPrimaryKeyJump = false

      await new Promise<void>((resolve, reject) => {
        const request = index.openCursor(range, 'next')
        request.onsuccess = () => {
          const idbCursor = request.result
          if (!idbCursor) {
            resolve()
            return
          }

          const key = idbCursor.key as unknown[]
          const entryUpdatedAt = String(key[1] ?? '')
          const entryId = String(idbCursor.primaryKey)

          if (cursor && entryUpdatedAt === cursor.updatedAt && entryId <= cursor.id) {
            if (
              !triedPrimaryKeyJump &&
              entryId < cursor.id &&
              typeof idbCursor.continuePrimaryKey === 'function'
            ) {
              triedPrimaryKeyJump = true
              try {
                idbCursor.continuePrimaryKey([ownerId, cursor.updatedAt], cursor.id)
                return
              } catch {
                // 回退顺序 continue
              }
            }
            idbCursor.continue()
            return
          }

          const light = lightParseMemoryItemForSyncCount(idbCursor.value)
          if (light && isCloudSyncableMemoryItem(light)) {
            const deadEntry = deadLetters?.[entryId]
            const blocked = deadEntry != null && deadEntry.updatedAtAtFailure === light.updatedAt
            if (!blocked) {
              count += 1
            }
          }

          idbCursor.continue()
        }
        request.onerror = () => reject(request.error ?? new Error('IndexedDB 同步候选计数游标失败'))
      })

      return count
    })
  }

  /**
   * 统计指定 owner 条目数（可选类型 / 软删）。
   * GET_SYNC_STATUS 计数用，避免为 pending 增量再物化全表。
   */
  async countByOwnerId(
    ownerId: string,
    options: { includeDeleted?: boolean; type?: SupportedMemoryItemType } = {}
  ): Promise<number> {
    await this.ensureReady()
    const includeDeleted = options.includeDeleted ?? false
    const type = options.type

    return indexedDBManager.withTransaction(
      [MEMORY_ITEM_STORE, ACTIVE_INDEX_BACKFILL_META_STORE],
      'readonly',
      async transaction => {
        const store = transaction.objectStore(MEMORY_ITEM_STORE)
        if (!includeDeleted) {
          const activeIndexName = type
            ? MEMORY_ITEM_INDEX_BY_OWNER_TYPE_ACTIVE_UPDATED
            : MEMORY_ITEM_INDEX_BY_OWNER_ACTIVE_UPDATED
          if (await isActiveSparseIndexReadyInTx(transaction, store, ownerId, activeIndexName)) {
            const activeRange = type
              ? IDBKeyRange.bound([ownerId, type, ''], [ownerId, type, '\uffff'])
              : IDBKeyRange.bound([ownerId, ''], [ownerId, '\uffff'])
            const count = await requestToPromise(store.index(activeIndexName).count(activeRange))
            return typeof count === 'number' ? count : 0
          }
        }

        const index = type
          ? store.index(MEMORY_ITEM_INDEX_BY_OWNER_TYPE_UPDATED)
          : store.index(MEMORY_ITEM_INDEX_BY_OWNER)
        const range = type
          ? IDBKeyRange.bound([ownerId, type, ''], [ownerId, type, '\uffff'])
          : IDBKeyRange.only(ownerId)
        const raws = await idbIndexGetAllValues(index, { query: range, direction: 'next' })
        let count = 0
        for (const raw of raws) {
          if (includeDeleted) {
            if (isLightweightValidMemoryRow(raw, ownerId, type)) {
              count += 1
            }
          } else if (isLightweightActiveMemoryRow(raw, ownerId, type)) {
            count += 1
          }
        }
        return count
      }
    )
  }

  /**
   * GET_SYNC_STATUS：单事务单游标聚合 total / syncable / pendingPush / bookmarkNote。
   * 轻量字段检查（不全行 Zod）；syncable / bookmarkNote 默认不含软删。
   * pendingPush：
   * - 活跃云同步面摘录：无水位全计；有水位则 **严格大于** 才计
   * - 软删墓碑：仅水位存在且 updatedAt 严格大于水位时计（从未同步的空库不被墓碑拦截）
   * 与 selectMemoryItemsToPush 的 ≥ 水位重推分工。
   */
  async aggregateOwnerSyncCounts(
    ownerId: string,
    options: { lastPushedAt?: string; includeDeleted?: boolean } = {}
  ): Promise<{
    total: number
    syncable: number
    pendingPush: number
    bookmarkNote: number
    /** 云同步面未回收软删墓碑数（开同步四象限判定用，防全删后走 align_remote 复活） */
    tombstoneCount: number
    /** 待推最老条目 updatedAt（ISO）；无 pending 为 null（探针积压用） */
    oldestPendingUpdatedAt: string | null
  }> {
    await this.ensureReady()
    const includeDeleted = options.includeDeleted ?? false
    const lastPushedAt = options.lastPushedAt

    return indexedDBManager.withTransaction(MEMORY_ITEM_STORE, 'readonly', async transaction => {
      const store = transaction.objectStore(MEMORY_ITEM_STORE)
      const index = store.index(MEMORY_ITEM_INDEX_BY_OWNER_UPDATED)
      const range = IDBKeyRange.bound([ownerId, ''], [ownerId, '\uffff'])

      let total = 0
      let syncable = 0
      let pendingPush = 0
      let bookmarkNote = 0
      let tombstoneCount = 0
      let oldestPendingUpdatedAt: string | null = null

      await new Promise<void>((resolve, reject) => {
        const request = index.openCursor(range)
        request.onsuccess = () => {
          const cursor = request.result
          if (!cursor) {
            resolve()
            return
          }
          const light = lightParseMemoryItemForSyncCount(cursor.value)
          if (light) {
            const isActive = light.deletedAt == null
            if (includeDeleted || isActive) {
              total += 1
              if (isActive && light.hasBookmarkNote) {
                bookmarkNote += 1
              }
              if (isActive && isCloudSyncableMemoryItem(light)) {
                syncable += 1
              }
            }
            if (isCloudSyncableMemoryItem(light)) {
              let isPending = false
              if (light.deletedAt != null) {
                tombstoneCount += 1
                // 软删墓碑：无水位不计（空库退出不被拦）
                if (lastPushedAt && light.updatedAt > lastPushedAt) {
                  pendingPush += 1
                  isPending = true
                }
              } else if (!lastPushedAt || light.updatedAt > lastPushedAt) {
                pendingPush += 1
                isPending = true
              }
              if (
                isPending &&
                (oldestPendingUpdatedAt == null || light.updatedAt < oldestPendingUpdatedAt)
              ) {
                oldestPendingUpdatedAt = light.updatedAt
              }
            }
          }
          cursor.continue()
        }
        request.onerror = () => reject(request.error ?? new Error('IndexedDB 游标读取失败'))
      })

      return { total, syncable, pendingPush, bookmarkNote, tombstoneCount, oldestPendingUpdatedAt }
    })
  }

  /**
   * 将 fromOwnerId 下全部条目的 ownerId 改为 toOwnerId（保留 sourceLocalProfileId）。
   * 用于：退出时书签回迁本地档 / 登录迁移 Import；「本机覆盖云端」前的归属迁移。
   */
  async remapOwnerId(fromOwnerId: string, toOwnerId: string): Promise<number> {
    return this.remapOwnerIdByType(fromOwnerId, toOwnerId)
  }

  /**
   * 按类型将 fromOwnerId → toOwnerId（含软删）。
   * `type` 省略则迁全部。登录迁移 Import 用：摘录 / 本地档书签分型迁移。
   */
  async remapOwnerIdByType(
    fromOwnerId: string,
    toOwnerId: string,
    type?: SupportedMemoryItemType
  ): Promise<number> {
    if (fromOwnerId === toOwnerId) {
      return 0
    }

    const items = await this.listAllByOwnerId(fromOwnerId, { includeDeleted: true })
    const selected = type ? items.filter(item => item.type === type) : items
    if (selected.length === 0) {
      return 0
    }

    const remapped = selected.map(item => ({
      ...item,
      ownerId: toOwnerId
    }))
    await this.putMany(remapped)
    // 迁空：物理删倒排 + meta 空壳；仍有残留：标 dirty 由后续 ensureReady 重建
    const remaining = await this.listAllByOwnerId(fromOwnerId, { includeDeleted: true })
    if (remaining.length === 0) {
      await keywordIndexRepository.deleteOwnerIndex(fromOwnerId)
    } else {
      await keywordIndexRepository.markDirty(fromOwnerId)
    }
    // 清理 fromOwner 摘录去重、savedAt 与稀疏活跃索引回填 meta 残留（新桶靠写入口补键；旧桶 meta 不可复用）
    await indexedDBManager.withTransaction(
      [EXCERPT_DEDUPE_META_STORE, SAVED_AT_BACKFILL_META_STORE, ACTIVE_INDEX_BACKFILL_META_STORE],
      'readwrite',
      async transaction => {
        await requestToPromise(
          transaction.objectStore(EXCERPT_DEDUPE_META_STORE).delete(fromOwnerId)
        )
        if (transaction.objectStoreNames.contains(SAVED_AT_BACKFILL_META_STORE)) {
          await requestToPromise(
            transaction.objectStore(SAVED_AT_BACKFILL_META_STORE).delete(fromOwnerId)
          )
        }
        if (transaction.objectStoreNames.contains(ACTIVE_INDEX_BACKFILL_META_STORE)) {
          await requestToPromise(
            transaction.objectStore(ACTIVE_INDEX_BACKFILL_META_STORE).delete(fromOwnerId)
          )
        }
      }
    )
    return remapped.length
  }

  /**
   * 用给定条目集覆盖本机指定 owner 的 `memory_items`（同步合并 / 云端覆盖）。
   * 仅条目替换 + 对被移除条目联动清派生行；**不**整桶销毁不可重建资产
   * （`memory_page_previews` / `memory_region_previews` / `portrait_facts` 整表保留，仅删失联行）。
   * 整桶销毁请走 `purgeOwnerLocalData`（application/identity）。
   * 调用方应保证 items 的 ownerId 已是目标账号。
   */
  async replaceOwnerItems(ownerId: string, items: MemoryItem[]): Promise<number> {
    await this.ensureReady()

    const previous = await this.listAllByOwnerId(ownerId, { includeDeleted: true })
    const nextItems = items
      .filter(item => item.ownerId === ownerId)
      .map(item => normalizeMemoryItemForPersist(item))
    const previousIds = new Set(previous.map(item => item.id))
    const nextIds = new Set(nextItems.map(item => item.id))
    const removedIds = [...previousIds.difference(nextIds)]

    await indexedDBManager.withTransaction(
      [MEMORY_ITEM_STORE, SAVED_AT_BACKFILL_META_STORE, ACTIVE_INDEX_BACKFILL_META_STORE],
      'readwrite',
      async transaction => {
        const store = transaction.objectStore(MEMORY_ITEM_STORE)
        const index = store.index(MEMORY_ITEM_INDEX_BY_OWNER)
        const range = IDBKeyRange.only(ownerId)

        // getAllKeys + 批量 delete：删除前不反序列化整库 value
        const keys = await idbIndexGetAllKeys(index, range)
        for (const key of keys) {
          await requestToPromise(store.delete(key))
        }

        for (const item of nextItems) {
          await requestToPromise(store.put(item))
        }

        if (nextItems.length === 0) {
          if (transaction.objectStoreNames.contains(SAVED_AT_BACKFILL_META_STORE)) {
            await requestToPromise(
              transaction.objectStore(SAVED_AT_BACKFILL_META_STORE).delete(ownerId)
            )
          }
          if (transaction.objectStoreNames.contains(ACTIVE_INDEX_BACKFILL_META_STORE)) {
            await requestToPromise(
              transaction.objectStore(ACTIVE_INDEX_BACKFILL_META_STORE).delete(ownerId)
            )
          }
        }
      }
    )
    bumpMemoryUrlRevision()

    // 整侧覆盖后倒排需重建；留 dirty 占位供后续 ensureReady
    await keywordIndexRepository.clearOwnerIndex(ownerId)
    await this.cascadeDerivedForRemovedItems({
      ownerId,
      removedIds,
      previousItems: previous,
      nextItems
    })

    return nextItems.length
  }

  /**
   * 条目被移除时联动清对应派生行（命题 / 向量 / 死链 / 裁剪图 / 页预览 URL / duplicate-group）。
   * **不**清 `portrait_facts`（owner 级画像状态，非条目派生）。
   */
  private async cascadeDerivedForRemovedItems(input: {
    ownerId: string
    removedIds: readonly string[]
    previousItems: readonly MemoryItem[]
    nextItems: readonly MemoryItem[]
  }): Promise<void> {
    const { ownerId, removedIds, previousItems, nextItems } = input
    if (removedIds.length === 0) {
      return
    }

    const removedSet = new Set(removedIds)
    for (const id of removedIds) {
      await memoryNotesRepository.deleteBySource({ ownerId, sourceMemoryItemId: id })
      await memoryNoteEmbeddingRepository.deleteBySource({ ownerId, sourceMemoryItemId: id })
      await memoryLinkStatusRepository.deleteBySource(ownerId, id)
      await regionPreviewRepository.deleteByMemoryItemId(id)
    }

    // 媒体旁路：按条目释放 refs；共享 blob 零引用才物理删
    await memoryMediaRepository.releaseMediaForMemoryItems(ownerId, removedIds)

    await dreamingDuplicateGroupRepository.removeSourceIds(ownerId, removedSet)

    // 页预览按 URL：仅当无剩余条目仍占用同一 urlKey 时删除
    const keptUrlKeys = new Set<string>()
    for (const item of nextItems) {
      const url = memoryItemPrimaryUrl(item)
      if (!url) {
        continue
      }
      const key = normalizePagePreviewUrlKey(url)
      if (key) {
        keptUrlKeys.add(key)
      }
    }
    const candidateUrlKeys = new Set<string>()
    for (const item of previousItems) {
      if (!removedSet.has(item.id)) {
        continue
      }
      const url = memoryItemPrimaryUrl(item)
      if (!url) {
        continue
      }
      const key = normalizePagePreviewUrlKey(url)
      if (key && !keptUrlKeys.has(key)) {
        candidateUrlKeys.add(key)
      }
    }
    for (const urlKey of candidateUrlKeys) {
      await pagePreviewRepository.deleteByUrl(ownerId, urlKey)
    }

    // 桶已空：dreaming meta 无条目可挂，硬清占位
    if (nextItems.length === 0) {
      await memoryNotesMetaRepository.clearOwnerMeta(ownerId)
    }
  }

  private async buildBookmarkItem(input: CreateBookmarkInput): Promise<MemoryItem> {
    const [ownerId, profile] = await Promise.all([getCurrentOwnerId(), getOrCreateLocalProfile()])
    return createBookmarkMemoryItem({
      ...input,
      ownerId,
      sourceLocalProfileId: profile.localProfileId
    })
  }

  private async buildTextExcerptItem(input: CreateTextExcerptInput): Promise<MemoryItem> {
    const [ownerId, profile] = await Promise.all([getCurrentOwnerId(), getOrCreateLocalProfile()])
    return createTextExcerptMemoryItem({
      ...input,
      ownerId,
      sourceLocalProfileId: profile.localProfileId
    })
  }

  /**
   * 写回 enrichment 合并后的整条 MemoryItem（由调用方保留 updatedAt）。
   * 仅供异步 LLM / 规则回填使用，勿用于用户编辑路径。
   */
  async putEnrichmentClues(item: MemoryItem): Promise<void> {
    await this.put(item)
  }

  /**
   * 按类型单遍拉全当前 owner 未软删条目（AG-OPT-04）。
   * 越过 {@link MEMORY_OWNER_TYPE_LEGACY_SCAN_CAP} 时打 warn，不截断。
   */
  private async listByOwnerExhaustive(options: {
    type: SupportedMemoryItemType
    /** 日志用扫描标签 */
    scanLabel: string
  }): Promise<MemoryItem[]> {
    const collected = await this.listAllActiveByOwner({
      type: options.type,
      sort: 'newest'
    })

    if (collected.length > MEMORY_OWNER_TYPE_LEGACY_SCAN_CAP) {
      logger.warn('Memory', 'owner 类型扫描已越过历史 5000 硬窗，继续读全（单遍）', {
        scanLabel: options.scanLabel,
        type: options.type,
        scannedCount: collected.length,
        legacyCap: MEMORY_OWNER_TYPE_LEGACY_SCAN_CAP
      })
    }

    return collected
  }

  /**
   * 物理删除若干条目（腾配额；软删不释放磁盘）。
   * 同步更新倒排；失败标 dirty。
   */
  async hardDeleteMany(ids: string[]): Promise<number> {
    const uniqueIds = [...new Set(ids.map(id => id.trim()).filter(Boolean))]
    if (uniqueIds.length === 0) {
      return 0
    }

    await this.ensureReady()
    const ownerId = await getCurrentOwnerId()
    let deleted = 0

    const deletedIds: string[] = []
    for (const id of uniqueIds) {
      const existing = await this.getById(id, ownerId, { includeDeleted: true })
      if (!existing || existing.ownerId !== ownerId) {
        continue
      }
      const previousTokens = extractDocumentIndexTokens(existing)
      await indexedDBManager.withTransaction(MEMORY_ITEM_STORE, 'readwrite', async transaction => {
        const store = transaction.objectStore(MEMORY_ITEM_STORE)
        await requestToPromise(store.delete(id))
      })
      deleted += 1
      deletedIds.push(id)
      if (previousTokens.length > 0) {
        const applied = await keywordIndexRepository.applyItemTokenDiff({
          ownerId,
          itemId: id,
          previousTokens,
          nextTokens: []
        })
        if (!applied.applied) {
          await keywordIndexRepository.markDirty(ownerId)
        }
      }
    }

    if (deletedIds.length > 0) {
      bumpMemoryUrlRevision()
      await memoryMediaRepository.releaseMediaForMemoryItems(ownerId, deletedIds)
    }

    return deleted
  }

  /**
   * 本地墓碑回收：仅物理删除满足以下全部条件的软删行（每批 ≤ 200）：
   * 1. `deletedAt != null`
   * 2. 已确认上云：`lastPushedAt` 存在且 `updatedAt <= lastPushedAt`（未上云墓碑永不清）
   * 3. 超过留存期：`deletedAt < now - retentionDays`
   */
  async pruneConfirmedLocalTombstones(
    ownerId: string,
    options: {
      lastPushedAt?: string
      retentionDays?: number
      nowMs?: number
      batchSize?: number
    }
  ): Promise<{ prunedCount: number; skippedUnpushedCount: number }> {
    await this.ensureReady()
    const retentionDays = Math.max(
      1,
      Math.floor(options.retentionDays ?? LOCAL_TOMBSTONE_RETENTION_DAYS)
    )
    const nowMs = options.nowMs ?? Date.now()
    const cutoffIso = new Date(nowMs - retentionDays * 86_400_000).toISOString()
    const lastPushedAt = options.lastPushedAt
    const batchSize = Math.max(
      1,
      Math.min(
        LOCAL_TOMBSTONE_PRUNE_BATCH_SIZE,
        Math.floor(options.batchSize ?? LOCAL_TOMBSTONE_PRUNE_BATCH_SIZE)
      )
    )

    const eligibleIds: string[] = []
    let skippedUnpushedCount = 0

    await indexedDBManager.withTransaction(MEMORY_ITEM_STORE, 'readonly', async transaction => {
      const store = transaction.objectStore(MEMORY_ITEM_STORE)
      const index = store.index(MEMORY_ITEM_INDEX_BY_OWNER_UPDATED)
      const range = IDBKeyRange.bound([ownerId, ''], [ownerId, '\uffff'])
      await new Promise<void>((resolve, reject) => {
        const request = index.openCursor(range)
        request.onsuccess = () => {
          const cursor = request.result
          if (!cursor) {
            resolve()
            return
          }
          if (!isRawMemoryRowSoftDeleted(cursor.value)) {
            cursor.continue()
            return
          }
          const item = safeParseMemoryItem(cursor.value)
          if (item && item.deletedAt != null) {
            if (!lastPushedAt || item.updatedAt > lastPushedAt) {
              skippedUnpushedCount += 1
            } else if (item.deletedAt < cutoffIso) {
              eligibleIds.push(item.id)
            }
          }
          cursor.continue()
        }
        request.onerror = () => reject(request.error ?? new Error('IndexedDB 墓碑回收游标失败'))
      })
    })

    let prunedCount = 0
    for (let offset = 0; offset < eligibleIds.length; offset += batchSize) {
      const chunk = eligibleIds.slice(offset, offset + batchSize)
      await indexedDBManager.withTransaction(MEMORY_ITEM_STORE, 'readwrite', async transaction => {
        const store = transaction.objectStore(MEMORY_ITEM_STORE)
        await Promise.all(chunk.map(id => requestToPromise(store.delete(id))))
      })
      prunedCount += chunk.length
    }

    if (prunedCount > 0) {
      bumpMemoryUrlRevision()
      await memoryMediaRepository.releaseMediaForMemoryItems(ownerId, eligibleIds)
    }

    return { prunedCount, skippedUnpushedCount }
  }

  private async put(
    item: MemoryItem,
    options?: { previous?: MemoryItem | null }
  ): Promise<MemoryItem> {
    await this.ensureReady()
    const validated = normalizeMemoryItemForPersist(item)

    const previous =
      options?.previous !== undefined
        ? options.previous
        : await this.getById(validated.id, validated.ownerId, { includeDeleted: true })

    await indexedDBManager.withTransaction(MEMORY_ITEM_STORE, 'readwrite', async transaction => {
      const store = transaction.objectStore(MEMORY_ITEM_STORE)
      await requestToPromise(store.put(validated))
    })
    bumpMemoryUrlRevision()

    reconcilePendingVaultPurgeAfterOwnerWrite(validated.ownerId)
    await this.applyPutSideEffects(validated, previous)
    return validated
  }

  /**
   * put 事务外副作用：倒排 token diff + Dreaming duplicate-group 链接。
   * createTextExcerpt 新建路径与 put 共用，避免两套不一致写路径。
   */
  private async applyPutSideEffects(
    validated: MemoryItem,
    previous: MemoryItem | null
  ): Promise<void> {
    const previousTokens = previous ? extractDocumentIndexTokens(previous) : []
    const nextTokens = extractDocumentIndexTokens(validated)
    const tokensChanged = !sameTokenSet(previousTokens, nextTokens)

    if (tokensChanged) {
      const applied = await keywordIndexRepository.applyItemTokenDiff({
        ownerId: validated.ownerId,
        itemId: validated.id,
        previousTokens,
        nextTokens
      })
      if (!applied.applied) {
        await keywordIndexRepository.markDirty(validated.ownerId)
      }
    }

    // Dreaming：duplicate-group 只标不删；软删行仍可保留链接供夜间重挂
    if (validated.deletedAt == null) {
      try {
        await dreamingDuplicateGroupRepository.upsertLink(buildCaptureDreamingPreprocess(validated))
      } catch (error) {
        // 派生失败不得挡主写路径
        logger.warn('Dreaming', 'duplicate-group 写入失败（主条目已落库）', {
          itemId: validated.id,
          error: error instanceof Error ? error.message : String(error)
        })
      }
    }
  }
}

export const memoryItemRepository = new MemoryItemRepository()
