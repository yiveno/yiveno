/**
 * MemoryItem 应用服务。
 * Background 通过此层访问持久化，UI 通过 sendMessage 间接调用。
 */

import { buildExcerptMediaPendingRefs } from '@/application/memory/build-excerpt-media-pending-refs'
import { kickExcerptMediaQueue } from '@/application/memory/excerpt-media-queue'
import {
  appendNoteEntry,
  attachCaptureNote,
  deleteNoteEntry,
  listAliveNotesForMemoryItem,
  updateNoteEntryBody
} from '@/application/memory/note-timeline-service'
import { clearExcerptMediaRepairInventoryCache } from '@/infrastructure/storage/excerpt-media-repair-inventory-cache'
import { enqueuePendingCaptureNote } from '@/infrastructure/storage/capture-note-pending-storage'
import { scheduleBookmarkOgPreviewEnqueue } from '@/application/memory/bookmark-og-preview-enqueue-service'
import { scheduleAsyncMemoryEmbedding } from '@/application/memory/schedule-async-memory-embedding'
import { scheduleAsyncMemoryLlmEnrichment } from '@/application/memory/schedule-async-memory-llm-enrichment'
import { isExcerptTitlePending } from '@/core/memory/manual-excerpt-title'
import { shouldRequestLlmMemoryEnrichment } from '@/core/memory/should-request-llm-memory-enrichment'
import {
  RECALL_FALLBACK_SCAN_LIMIT,
  RECALL_SCAN_LIMIT
} from '@/application/recall/backends/recall-scan-limit'
import { optionalProp } from '@/core/common/optional-props'
import {
  BOOKMARK_NOTE_CLIENT_MAX,
  BookmarkNoteLimitError,
  EXCERPT_NOTE_CLIENT_MAX
} from '@/core/memory/bookmark-note-annotation'
import type { CreateBookmarkInput, CreateTextExcerptInput } from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { SupportedMemoryItemType } from '@/core/memory/memory-item-type'
import { NoteEntryLimitError } from '@/core/memory/note-entry'
import {
  buildFilterClueFromParsed,
  memoryItemMatchesObjectTypeForHardGate,
  pickPostingLookupTokensFromParsed,
  shouldApplyTypeHardGate,
  shouldRecallByConstraintNeighborhood
} from '@/core/recall/orchestrate-keyword-recall'
// objectType surfaces 仅用于倒排探针（与 content filterClue 分开打分，避免拼句改分词）
import { RECALL_OBJECT_TYPE_CANONICAL_SURFACES } from '@/core/recall/parse-recall-clue-lexicon'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'
import { pickPostingLookupTokens } from '@/core/recall/extract-document-index-tokens'
import { filterMemoryItemsByKeyword } from '@/core/recall/keyword-filter'
import { KEYWORD_INDEX_CANDIDATE_ID_CAP } from '@/infrastructure/indexeddb/constants'
import { logger } from '@/infrastructure/logging/logger'
import { keywordIndexRepository } from '@/infrastructure/indexeddb/keyword-index-repository'
import {
  memoryItemRepository,
  type ListMemoryItemsOptions,
  type ListTailOrPrevPageByUpdatedAtOptions,
  type ListTailOrPrevPageByUpdatedAtResult,
  type MemoryItemRepository,
  type SoftDeleteManyOptions,
  type SoftDeleteManyResult,
  type UpsertBookmarkFromChromeResult
} from '@/infrastructure/indexeddb/memory-item-repository'
import { scheduleDebouncedExcerptCloudSync } from '@/infrastructure/sync/memory-cloud-sync-trigger'

export class MemoryItemService {
  constructor(private readonly repository: MemoryItemRepository = memoryItemRepository) {}

  /** 捕获当前页为 Bookmark MemoryItem；落库后异步稀疏 LLM enrichment + Pro embedding。 */
  async captureBookmark(input: CreateBookmarkInput): Promise<MemoryItem> {
    const item = await this.repository.createBookmark(input)
    scheduleAsyncMemoryLlmEnrichment(item.id)
    scheduleAsyncMemoryEmbedding(item.id)
    if (item.type === 'bookmark') {
      scheduleBookmarkOgPreviewEnqueue(item)
    }
    return item
  }

  /**
   * 从 Chrome 书签 upsert Bookmark MemoryItem。
   * **不**调度 LLM enrichment / embedding：sync/reconcile / bulk 可能成千上万条。
   * 增量 created/changed 由 `chrome-bookmark-sync-service` 单条入队；显式单条写入仍可经 {@link captureBookmark}（测试 / 内部）。
   */
  async upsertBookmarkFromChrome(input: CreateBookmarkInput): Promise<MemoryItem> {
    const { item } = await this.repository.upsertBookmarkFromChrome(input)
    return item
  }

  /**
   * 同 {@link upsertBookmarkFromChrome}，额外返回是否实际 put / 是否新建
   * （repair 汇总未变跳过、og 预览仅新入库副作用）。
   */
  async upsertBookmarkFromChromeDetailed(
    input: CreateBookmarkInput
  ): Promise<UpsertBookmarkFromChromeResult> {
    return this.repository.upsertBookmarkFromChrome(input)
  }

  /**
   * 捕获选中文本为 Text Excerpt MemoryItem；落库后异步稀疏 LLM enrichment + Pro embedding。
   * 命中保存去重时跳过 enrichment/embedding（已存条目落库时已调度过，不重复烧配额）。
   * 附注走时间轴：新建 = 首节点；duplicate = 追加新节点（不覆盖、不因已有附注丢弃）。
   * 节点写入失败向上抛——不得假报全成功。
   */
  async captureTextExcerpt(
    input: CreateTextExcerptInput,
    options?: {
      /** 手动摘录：同事务入队 Markdown 图片 refs，并踢 SW 抓取队列（不等待抓取） */
      enqueueExcerptMedia?: boolean
    }
  ): Promise<{ item: MemoryItem; duplicate: boolean; mediaRefCount: number }> {
    // 条目落库不经 clues.note 直写；附注统一由时间轴落节点后再投影
    const noteForTimeline = input.clues?.note
    const inputWithoutNote: CreateTextExcerptInput = input.clues?.note
      ? {
          ...input,
          clues: (() => {
            const { note: _drop, ...rest } = input.clues
            return rest
          })()
        }
      : input

    const created = options?.enqueueExcerptMedia
      ? await this.repository.createTextExcerpt(inputWithoutNote, {
          buildMediaRefs: async item => {
            if (item.type !== 'text_excerpt') {
              return []
            }
            // MV3 SW 禁止动态 import；须静态导入（与 memory-handler / repair 同边界）
            return buildExcerptMediaPendingRefs({
              ownerId: item.ownerId,
              memoryItemId: item.id,
              selectedText: item.payload.selectedText
            })
          }
        })
      : await this.repository.createTextExcerpt(inputWithoutNote)

    if (noteForTimeline?.trim()) {
      try {
        await attachCaptureNote({
          item: created.item,
          note: noteForTimeline,
          duplicate: created.duplicate
        })
      } catch (error) {
        // 条目已落库、附注未写：登记半写待恢复，仍向上抛（不得假报全成功）
        try {
          await enqueuePendingCaptureNote({
            ownerId: created.item.ownerId,
            memoryItemId: created.item.id,
            note: noteForTimeline.trim(),
            duplicate: created.duplicate
          })
        } catch (enqueueError) {
          logger.warn('Memory', '登记半写附注待办失败', {
            memoryItemId: created.item.id,
            error: enqueueError instanceof Error ? enqueueError.message : String(enqueueError)
          })
        }
        throw error
      }
    }

    const item = (await this.repository.getById(created.item.id)) ?? created.item

    if (created.duplicate) {
      // 手动摘录 duplicate：标题仍待生成时补 enrichment（不入队 embedding）
      if (isExcerptTitlePending(item) && shouldRequestLlmMemoryEnrichment(item)) {
        scheduleAsyncMemoryLlmEnrichment(item.id)
      }
      // duplicate 也可能追加附注节点 → updatedAt 可能变；防抖合并触发
      scheduleDebouncedExcerptCloudSync()
      return { item, duplicate: true, mediaRefCount: 0 }
    }
    scheduleAsyncMemoryLlmEnrichment(item.id)
    scheduleAsyncMemoryEmbedding(item.id)
    // 摘录已落库：kick 失败不得把保存报失败；pending refs 由 alarm / 下次唤醒续跑
    if (options?.enqueueExcerptMedia && created.mediaRefCount > 0) {
      try {
        await clearExcerptMediaRepairInventoryCache()
      } catch (cacheError) {
        logger.warn('Memory', '摘录媒体盘点缓存清理失败', {
          memoryItemId: item.id,
          error: cacheError instanceof Error ? cacheError.message : String(cacheError)
        })
      }
      try {
        kickExcerptMediaQueue()
      } catch (error) {
        logger.warn('Memory', '摘录媒体队列启动失败（条目已保存，将由闹钟续跑）', {
          memoryItemId: item.id,
          mediaRefCount: created.mediaRefCount,
          error: error instanceof Error ? error.message : String(error)
        })
      }
    }
    scheduleDebouncedExcerptCloudSync()
    return { item, duplicate: false, mediaRefCount: created.mediaRefCount }
  }

  /** 列出当前用户的 MemoryItem。 */
  async list(options: ListMemoryItemsOptions = {}): Promise<MemoryItem[]> {
    return this.repository.listByOwner(options)
  }

  /** 反向索引直达尾页或按 beforeCursor 向上续载（O(limit)）。 */
  async listTailOrPrevPage(
    options: ListTailOrPrevPageByUpdatedAtOptions = {}
  ): Promise<ListTailOrPrevPageByUpdatedAtResult> {
    return this.repository.listTailOrPrevPageByUpdatedAt(options)
  }

  /**
   * 单遍全量列出当前用户未软删条目（可按 type / sort / query）。
   * Vault / 关键词检索全库路径用；禁止 offset 循环。
   */
  async listAllActive(
    options: {
      type?: SupportedMemoryItemType
      sort?: ListMemoryItemsOptions['sort']
      query?: string
    } = {}
  ): Promise<MemoryItem[]> {
    return this.repository.listAllActiveByOwner({
      ...optionalProp('type', options.type),
      ...optionalProp('sort', options.sort),
      ...optionalProp('query', options.query)
    })
  }

  /**
   * 是否存在至少一条未软删有效条目（找到即停）。
   * Recall 空库门禁透传。
   */
  async hasAnyActive(type?: SupportedMemoryItemType): Promise<boolean> {
    return this.repository.hasAnyActiveByOwner(type)
  }

  /**
   * 「已提炼」徽标轻量索引：auto_extract 且有 sourceUrl 的 id + sourceUrl。
   * 不回正文 / embedding。
   */
  async listAutoExtractIndexEntries(): Promise<Array<{ id: string; sourceUrl: string }>> {
    const items = await this.repository.listAutoExtractExcerpts()
    const entries: Array<{ id: string; sourceUrl: string }> = []
    for (const item of items) {
      if (item.type !== 'text_excerpt') {
        continue
      }
      const sourceUrl = item.payload.sourceUrl?.trim()
      if (!sourceUrl) {
        continue
      }
      entries.push({ id: item.id, sourceUrl })
    }
    return entries
  }

  /** 统计当前用户未软删条目数（可按 type / query 过滤）。 */
  async countActive(type?: SupportedMemoryItemType, query?: string): Promise<number> {
    if (query === undefined) {
      return this.repository.countActiveByOwner(type)
    }
    return this.repository.countActiveByOwner(type, query)
  }

  /**
   * 倒排命中路径对称补扫（I1 / X-04）：保留全部倒排基项优先序，再补齐未覆盖类型
   *（`bookmark` ↔ `text_excerpt` 双向），去重后裁到 `limit`。
   *
   * **禁止**补齐类型前置后 slice——海量补扫会把倒排基项挤出候选（AG-OPT-03）。
   * 各类型拉取上限与全表 fallback 对齐（`RECALL_FALLBACK_SCAN_LIMIT`）：禁止按新近截到 500
   *（老书签/老摘录不得被小窗口挤出）。
   * 仅 inverted 命中路径调用；不改 `source:'inverted'`（I2）。
   * X-04 形态：倒排锁死摘录时书签仍须入候选；反向（仅书签）同样补齐摘录。
   */
  private async mergeSymmetricTypesIntoCandidates(
    baseItems: MemoryItem[],
    limit: number
  ): Promise<MemoryItem[]> {
    const [bookmarks, excerpts] = await Promise.all([
      this.repository.listByOwner({
        type: 'bookmark',
        limit: RECALL_FALLBACK_SCAN_LIMIT
      }),
      this.repository.listByOwner({
        type: 'text_excerpt',
        limit: RECALL_FALLBACK_SCAN_LIMIT
      })
    ])
    if (bookmarks.length === 0 && excerpts.length === 0) {
      return baseItems
    }
    if (bookmarks.length >= RECALL_FALLBACK_SCAN_LIMIT) {
      logger.info('Memory', 'Recall 候选：书签合并达安全上限，已截断', {
        bookmarkCount: bookmarks.length,
        limit: RECALL_FALLBACK_SCAN_LIMIT
      })
    }
    if (excerpts.length >= RECALL_FALLBACK_SCAN_LIMIT) {
      logger.info('Memory', 'Recall 候选：摘录合并达安全上限，已截断', {
        excerptCount: excerpts.length,
        limit: RECALL_FALLBACK_SCAN_LIMIT
      })
    }
    const seen = new Set(baseItems.map(item => item.id))
    const merged = [...baseItems]
    // 补扫顺序：书签 → 摘录；基项已在前，截断不挤出（AG-OPT-03）
    for (const item of [...bookmarks, ...excerpts]) {
      if (merged.length >= limit) {
        break
      }
      if (seen.has(item.id)) {
        continue
      }
      merged.push(item)
      seen.add(item.id)
    }
    return merged
  }

  /**
   * 约束邻域候选：按 type 预留书签保底配额（与摘录对半，空余互相回填）。
   * 老摘录不得占满 `RECALL_SCAN_LIMIT` 后清空当日新书签。
   */
  private async listConstraintNeighborhoodCandidates(limit: number): Promise<MemoryItem[]> {
    const bookmarkQuota = Math.floor(limit / 2)
    const bookmarks = await this.repository.listByOwner({
      type: 'bookmark',
      limit: bookmarkQuota > 0 ? bookmarkQuota : limit
    })
    const excerptLimit = Math.max(0, limit - bookmarks.length)
    const excerpts =
      excerptLimit > 0
        ? await this.repository.listByOwner({
            type: 'text_excerpt',
            limit: excerptLimit
          })
        : []
    // 书签未用满配额时，把剩余名额补给摘录（已在 excerptLimit 体现）；摘录仍不足则再补书签
    if (bookmarks.length + excerpts.length < limit) {
      const extraBookmarkLimit = limit - bookmarks.length - excerpts.length
      const moreBookmarks = await this.repository.listByOwner({
        type: 'bookmark',
        limit: bookmarks.length + extraBookmarkLimit
      })
      const seen = new Set(bookmarks.map(item => item.id))
      const extras = moreBookmarks.filter(item => !seen.has(item.id)).slice(0, extraBookmarkLimit)
      logger.info('Memory', 'Recall 候选：约束邻域按 type 保底配额', {
        bookmarkCount: bookmarks.length + extras.length,
        excerptCount: excerpts.length,
        limit
      })
      return [...bookmarks, ...extras, ...excerpts].slice(0, limit)
    }
    logger.info('Memory', 'Recall 候选：约束邻域按 type 保底配额', {
      bookmarkCount: bookmarks.length,
      excerptCount: excerpts.length,
      limit
    })
    return [...bookmarks, ...excerpts].slice(0, limit)
  }

  /**
   * Recall 候选加载：优先关键词倒排预过滤；失败 / 无查询 token 则 fallback 全表扫描。
   * 约束邻域（无内容词 + 时间/刚存 + 类型）必须全表扫：倒排会按类型词面（如 bookmark）查 posting，
   * 真实书签标题几乎不含该词 → 空候选误报 no_match。
   *
   * 同一次 Recall：相同 posting token 只查一次；content+类型并集后裁回
   * {@link KEYWORD_INDEX_CANDIDATE_ID_CAP}（content 优先）。
   * inverted 命中后对称补扫未覆盖类型（mergeSymmetricTypes），避免单类型锁死漏另一类型（I1 / X-04）。
   */
  async listForKeywordRecall(input: {
    rawClue: string
    parsed: ParsedRecallClue
    limit?: number
  }): Promise<{ items: MemoryItem[]; source: 'inverted' | 'scan' }> {
    const limit = input.limit ?? RECALL_SCAN_LIMIT

    if (shouldRecallByConstraintNeighborhood(input.parsed)) {
      const items = await this.listConstraintNeighborhoodCandidates(limit)
      return { items, source: 'scan' }
    }

    // Batch 3B：先按精排词面查 posting；有命中才并入 objectType 词面扩池。
    // content posting 全空时不单独用类型词面锁倒排（否则 page 等常见类型会挤掉 scan 回退）。
    const filterClue = buildFilterClueFromParsed(input.parsed) || input.rawClue
    const contentTokens = pickPostingLookupTokens(filterClue)
    const postingTokens = pickPostingLookupTokensFromParsed(input.parsed)

    try {
      // 同一次 Recall 内 token 点查去重：content 命中后再扩类型词面时，只查增量 token
      const contentLookup = await keywordIndexRepository.lookupCandidateIdsByTokens(contentTokens)
      let lookup = contentLookup
      if (contentLookup != null && contentLookup.ids.length > 0) {
        const contentTokenSet = new Set(contentTokens)
        const extraTokens = postingTokens.filter(token => !contentTokenSet.has(token))
        if (extraTokens.length > 0) {
          const extraLookup = await keywordIndexRepository.lookupCandidateIdsByTokens(extraTokens)
          if (extraLookup != null) {
            // 合并后裁回 cap：content ids 优先，再填类型扩池，避免 2000+2000=4000
            const mergedIds: string[] = []
            const seen = new Set<string>()
            for (const id of contentLookup.ids) {
              if (mergedIds.length >= KEYWORD_INDEX_CANDIDATE_ID_CAP) {
                break
              }
              if (seen.has(id)) {
                continue
              }
              seen.add(id)
              mergedIds.push(id)
            }
            for (const id of extraLookup.ids) {
              if (mergedIds.length >= KEYWORD_INDEX_CANDIDATE_ID_CAP) {
                break
              }
              if (seen.has(id)) {
                continue
              }
              seen.add(id)
              mergedIds.push(id)
            }
            lookup = {
              ids: mergedIds,
              rebuilt: contentLookup.rebuilt || extraLookup.rebuilt
            }
          }
        }
      }
      // 空 id 不能当「库内无命中」：登录 remap 后 posting 可能与 Memory 不一致，
      // 否则整库仍在 IndexedDB 却每条线索都 no_match。
      if (lookup != null && lookup.ids.length > 0) {
        const items = await this.repository.getManyByIds(lookup.ids)
        if (items.length > 0) {
          // 先对称补齐类型再探针：探针失败才降级全表扫（避免单类型锁死漏另一类型）
          const merged = await this.mergeSymmetricTypesIntoCandidates(items, limit)
          const keywordProbe = filterMemoryItemsByKeyword(merged, filterClue, { limit: 1 })
          const typeBridgeProbe =
            keywordProbe.length === 0 &&
            (input.parsed.objectTypes ?? []).some(type => {
              const surface = RECALL_OBJECT_TYPE_CANONICAL_SURFACES[type]
              return Boolean(
                surface && filterMemoryItemsByKeyword(merged, surface, { limit: 1 }).length > 0
              )
            })
          // 类型硬门触发且倒排池内类型证据为 0：非视频主题词会锁死 inverted，挡掉标题无主题词的视频
          const typeAnchor = input.parsed.typeAnchor
          const hardGateClue = input.parsed.raw || input.rawClue
          const typeHardGateLocked =
            Boolean(typeAnchor) &&
            shouldApplyTypeHardGate(typeAnchor!, hardGateClue, input.parsed) &&
            !merged.some(item => memoryItemMatchesObjectTypeForHardGate(item, typeAnchor!))
          if (keywordProbe.length === 0 && !typeBridgeProbe) {
            logger.info('Memory', 'Recall 候选：倒排预过滤无关键词命中，降级全表扫', {
              invertedCount: items.length,
              mergedCount: merged.length,
              rebuilt: lookup.rebuilt
            })
          } else if (typeHardGateLocked) {
            logger.info('Memory', 'Recall 候选：倒排无类型证据，降级全表扫', {
              invertedCount: items.length,
              mergedCount: merged.length,
              typeAnchor,
              rebuilt: lookup.rebuilt
            })
          } else {
            logger.info('Memory', 'Recall 候选：倒排预过滤', {
              candidateCount: merged.length,
              invertedCount: items.length,
              rebuilt: lookup.rebuilt,
              typeBridgeProbe
            })
            return { items: merged, source: 'inverted' }
          }
        }
        logger.info('Memory', 'Recall 候选：倒排 id 无法读回条目，降级全表扫', {
          lookupCount: lookup.ids.length
        })
      } else if (lookup != null) {
        logger.info('Memory', 'Recall 候选：倒排无命中，降级全表扫', {
          rebuilt: lookup.rebuilt
        })
      }
    } catch (error) {
      logger.warn('Memory', 'Recall 候选：倒排查询失败，降级全表扫', {
        error: error instanceof Error ? error.message : String(error)
      })
    }

    // 倒排失败/无命中：全表扫（含摘录；listByOwner 无 type 已含摘录，不再二次 merge）
    const items = await this.repository.listByOwner({ limit: RECALL_FALLBACK_SCAN_LIMIT })
    const truncated = items.length >= RECALL_FALLBACK_SCAN_LIMIT
    logger.info('Memory', 'Recall 候选：全表扫描', {
      candidateCount: items.length,
      truncated
    })
    return { items: items.slice(0, RECALL_FALLBACK_SCAN_LIMIT), source: 'scan' }
  }

  /** 按 id 读取当前用户的 MemoryItem。 */
  async getById(id: string): Promise<MemoryItem | null> {
    return this.repository.getById(id)
  }

  /** 软删除 MemoryItem（支持透传 existing 收口重复读）。 */
  async softDelete(id: string, options?: { existing?: MemoryItem }): Promise<MemoryItem | null> {
    const item = options
      ? await this.repository.softDelete(id, options)
      : await this.repository.softDelete(id)
    // 仅摘录上云；书签软删不触发云增量
    if (item?.type === 'text_excerpt') {
      scheduleDebouncedExcerptCloudSync()
    }
    return item
  }

  /** 批量软删除 MemoryItem（分块单事务；有摘录被删时防抖触发一次云同步）。 */
  async softDeleteMany(
    ids: readonly string[],
    options?: SoftDeleteManyOptions
  ): Promise<SoftDeleteManyResult> {
    const result = await this.repository.softDeleteMany(ids, options)
    if (result.hasDeletedExcerpt) {
      scheduleDebouncedExcerptCloudSync()
    }
    return result
  }

  /**
   * 摘录（网页划重点 / 手动摘录）标题编辑：写 clues.title + titleSource=user、更新 updatedAt，并 force 重排 embedding。
   */
  async updateTitle(id: string, title: string): Promise<MemoryItem | null> {
    const updated = await this.repository.updateTitle(id, title)
    if (!updated) {
      return null
    }
    scheduleAsyncMemoryEmbedding(updated.id, { force: true })
    logger.info('Memory', '摘录标题已更新（user 锁定）', {
      itemId: updated.id,
      titlePreview: updated.clues.title?.slice(0, 48)
    })
    if (updated.type === 'text_excerpt') {
      scheduleDebouncedExcerptCloudSync()
    }
    return updated
  }

  /**
   * 兼容旧 UPDATE_MEMORY_NOTE：非空 → 追加时间轴节点并刷新投影；空串 → 拒绝（须按节点 DELETE）。
   * 书签 / 摘录共用时间轴；上限仍按锚点 CLIENT_MAX。
   */
  async updateNote(id: string, note: string): Promise<MemoryItem | null> {
    const existing = await this.repository.getById(id)
    if (!existing) {
      return null
    }

    const trimmed = note.trim()
    if (!trimmed) {
      throw new Error('NOTE_ENTRY_CLEAR_USE_DELETE')
    }

    try {
      if (existing.type === 'bookmark') {
        const url = existing.payload.url?.trim()
        if (!url) {
          throw new Error('bookmark_missing_url')
        }
        if (trimmed.length > BOOKMARK_NOTE_CLIENT_MAX) {
          throw new NoteEntryLimitError()
        }
        await appendNoteEntry({
          ownerId: existing.ownerId,
          anchor: { kind: 'bookmark_url', url },
          body: trimmed,
          origin: 'user_detail'
        })
      } else {
        if (trimmed.length > EXCERPT_NOTE_CLIENT_MAX) {
          throw new NoteEntryLimitError('EXCERPT_NOTE_TOO_LONG')
        }
        await appendNoteEntry({
          ownerId: existing.ownerId,
          anchor: { kind: 'memory_item', memoryItemId: existing.id },
          body: trimmed,
          origin: 'user_detail'
        })
      }
    } catch (error) {
      if (error instanceof NoteEntryLimitError) {
        throw new BookmarkNoteLimitError(error.message)
      }
      throw error
    }

    const updated = await this.repository.getById(id)
    if (updated) {
      // note 参与 embedding 文本 → force 重算
      scheduleAsyncMemoryEmbedding(updated.id, { force: true })
    }
    if (updated?.type === 'text_excerpt') {
      scheduleDebouncedExcerptCloudSync()
    }
    return updated
  }

  /** 详情时间轴：列出条目存活附注节点。 */
  async listNoteEntries(id: string) {
    const existing = await this.repository.getById(id)
    if (!existing) return null
    return listAliveNotesForMemoryItem(existing)
  }

  /** 详情时间轴：编辑单节点正文。 */
  async updateNoteEntry(input: { memoryItemId: string; noteEntryId: string; body: string }) {
    const existing = await this.repository.getById(input.memoryItemId)
    if (!existing) return null
    await updateNoteEntryBody({
      ownerId: existing.ownerId,
      id: input.noteEntryId,
      body: input.body
    })
    const updated = await this.repository.getById(input.memoryItemId)
    if (updated) {
      scheduleAsyncMemoryEmbedding(updated.id, { force: true })
    }
    if (updated?.type === 'text_excerpt') {
      scheduleDebouncedExcerptCloudSync()
    }
    return updated
  }

  /** 详情时间轴：删除单节点（墓碑）。 */
  async deleteNoteEntryForItem(input: { memoryItemId: string; noteEntryId: string }) {
    const existing = await this.repository.getById(input.memoryItemId)
    if (!existing) return null
    await deleteNoteEntry({
      ownerId: existing.ownerId,
      id: input.noteEntryId
    })
    const updated = await this.repository.getById(input.memoryItemId)
    if (updated) {
      scheduleAsyncMemoryEmbedding(updated.id, { force: true })
    }
    if (updated?.type === 'text_excerpt') {
      scheduleDebouncedExcerptCloudSync()
    }
    return updated
  }

  /** 书签树对齐表（chromeId / URL → Memory id；含附注）。 */
  async listBookmarkSyncAlignment() {
    return this.repository.listBookmarkSyncAlignment()
  }

  /** 记录打开：递增 openCount，更新 lastOpenedAt（不改 updatedAt）。 */
  async recordOpen(id: string): Promise<MemoryItem | null> {
    return this.repository.recordOpen(id)
  }

  /** 记录 settled 正例：递增 settledCount（§7.2；不改 updatedAt）。 */
  async recordSettle(id: string): Promise<MemoryItem | null> {
    return this.repository.recordSettle(id)
  }

  /** 否定反馈：递增 dismissCount（不改 updatedAt）。 */
  async recordDismiss(ids: string[]): Promise<number> {
    return this.repository.recordDismiss(ids)
  }

  /** 按 Chrome 书签 ID 软删除 Bookmark MemoryItem。 */
  async softDeleteByChromeBookmarkId(chromeBookmarkId: string): Promise<MemoryItem | null> {
    return this.repository.softDeleteByChromeBookmarkId(chromeBookmarkId)
  }
}

export const memoryItemService = new MemoryItemService()
