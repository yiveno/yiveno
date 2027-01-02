import { isCodedError } from '@/core/common/coded-error'
import { optionalProp } from '@/core/common/optional-props'
import { invalidateBookmarkVaultTreeOnChromeChange } from '@/background/handlers/import-handler'
import { invalidateBookmarkSyncAlignmentCache } from '@/application/memory/bookmark-sync-alignment-cache'
import { memoryItemService } from '@/application/memory/memory-item-service'
import { BookmarkNoteLimitError } from '@/core/memory/bookmark-note-annotation'
import {
  NoteEntryLimitError,
  summarizeAliveNotesByMemoryItemId,
  type MemoryItemNoteSummary
} from '@/core/memory/note-entry'
import { noteEntryRepository } from '@/infrastructure/indexeddb/note-entry-repository'
import { appendNoteEntry } from '@/application/memory/note-timeline-service'
import { searchVaultByOmniboxKeyword } from '@/application/vault/vault-keyword-search'
import {
  assertVaultBatchSnapshotRevision,
  countVaultBatchMatchingSelection,
  listNextVaultBatchSelectionIdChunk,
  resolveAllVaultBatchSelectionIds
} from '@/application/vault/vault-batch-selection-scan'
import {
  listSelectableExcerptIds,
  listVaultUnionPage
} from '@/application/vault/vault-union-page-service'
import { capturePagePreviewOnSave } from '@/application/memory/page-preview-capture-service'
import { recordMemoryOpen } from '@/application/memory/record-memory-open'
import {
  exportDetailExport,
  DetailExportError
} from '@/application/recall/export-detail-export-service'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import { stripMemoryItemsEmbeddingsForUi } from '@/core/memory/strip-memory-item-embeddings-for-ui'
import type {
  CaptureRegionPreviewResponse,
  MemoryBackgroundResponse,
  MemoryErrorCode
} from '@/core/messaging/memory-messages'
import {
  MemoryErrorCodeSchema,
  parseCaptureRegionPreviewPayload,
  parseCaptureManualTextExcerptPayload,
  parseCaptureTextExcerptPayload,
  parseCountVaultBatchSelectionPayload,
  parseDeleteMemoryItemPayload,
  parseDeleteMemoryItemsBatchPayload,
  parseDeleteVaultBatchSelectionChunkPayload,
  parseGetMemoryItemPayload,
  parseGetPagePreviewPayload,
  parseGetRegionPreviewPayload,
  parseListMemoryItemsPayload,
  parseListSelectableExcerptIdsPayload,
  parseListVaultUnionPagePayload,
  parseSearchVaultItemsPayload,
  parseRecordRecallDismissPayload,
  parseRecordRecallSettlePayload,
  parseExportDetailExportPayload,
  parseGetExcerptMediaRepairInventoryPayload,
  parseRetryExcerptMediaRefPayload,
  parseUpdateMemoryNotePayload,
  parseUpdateMemoryTitlePayload,
  parseCompleteManualExcerptTitlePayload,
  parseListNoteEntriesPayload,
  parseAddNoteEntryPayload,
  parseUpdateNoteEntryPayload,
  parseDeleteNoteEntryPayload
} from '@/core/messaging/memory-messages'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import { kickExcerptMediaQueue } from '@/application/memory/excerpt-media-queue'
import { kickMediaDownloadQueue } from '@/application/sync/media-download-queue'
import {
  cancelExcerptMediaRepair,
  clearPagePreviewCacheForCurrentOwner,
  getExcerptMediaRepairInventory,
  getExcerptMediaRepairProgress,
  getMemoryMediaUsage,
  startExcerptMediaRepair
} from '@/application/memory/excerpt-media-repair-service'
import { requestMemoryTitleComplete } from '@/infrastructure/ai/memory-title-api-client'
import { getUserSettings } from '@/infrastructure/settings/user-settings-service'
import { flashActionBadge } from '@/infrastructure/browser/action-badge'
import { notifyExcerptCaptureSucceeded } from '@/infrastructure/messaging/notify-excerpt-capture-succeeded'
import { normalizeManualTextExcerpt } from '@/core/capture/manual-text-excerpt'
import { isSavablePageUrl } from '@/infrastructure/browser/active-tab-reader'
import { captureVisibleTabRegionJpeg } from '@/infrastructure/browser/capture-visible-tab-jpeg'
import { pagePreviewRepository } from '@/infrastructure/indexeddb/page-preview-repository'
import {
  bytesToDataUrl,
  jpegDataUrlToBytes,
  normalizePagePreviewUrlKey
} from '@/infrastructure/indexeddb/page-preview-types'
import { regionPreviewRepository } from '@/infrastructure/indexeddb/region-preview-repository'
import {
  reportLinkFailure,
  reportLinkSuccess
} from '@/infrastructure/dev-hooks/report-link-outcome'
import { flowFail, flowOk, flowStart, previewText } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'
import { addChromeBookmarkDeleteTombstone } from '@/infrastructure/storage/chrome-bookmark-delete-tombstone-storage'
import { bumpExcerptCaptureCount } from '@/infrastructure/storage/first-recall-onboarding-storage'
import { bumpMemoryUrlRevision } from '@/infrastructure/memory/memory-url-revision'
import { bumpMemoryVaultRevision } from '@/infrastructure/storage/memory-vault-revision-storage'
import { ZodError } from 'zod'

/** 将未知错误归约为 MemoryErrorCode（右键失败页内反馈等复用）。 */
export function resolveMemoryErrorCode(error: unknown, fallback: MemoryErrorCode): MemoryErrorCode {
  if (isCodedError(error)) {
    const parsed = MemoryErrorCodeSchema.safeParse(error.errorCode)
    if (parsed.success) {
      return parsed.data
    }
  }
  return fallback
}

function toErrorResponse(errorCode: MemoryErrorCode, error?: unknown): MemoryBackgroundResponse {
  const code = error !== undefined ? resolveMemoryErrorCode(error, errorCode) : errorCode
  if (error instanceof Error) {
    return { ok: false, errorCode: code, error: error.message }
  }
  if (typeof error === 'string' && error.length > 0) {
    return { ok: false, errorCode: code, error }
  }
  return { ok: false, errorCode: code }
}

/**
 * Vault 手动录入摘录：归一化后走既有 captureTextExcerpt。
 * 不经页面可存性检查、不触发框选或页面预览截图。
 */
export async function handleCaptureManualTextExcerpt(
  payload: unknown
): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Capture', '手动录入摘录')
  try {
    const input = parseCaptureManualTextExcerptPayload(payload)
    const normalized = normalizeManualTextExcerpt({
      text: input.text,
      ...optionalProp('source', input.source),
      ...optionalProp('note', input.note),
      ...optionalProp('title', input.title),
      ...optionalProp('titleSource', input.titleSource)
    })
    if (!normalized) {
      flowOk('Capture', '手动录入摘录', startedAt, {
        ok: false,
        errorCode: 'MEMORY_OPERATION_FAILED',
        reason: 'empty_text'
      })
      return toErrorResponse('MEMORY_OPERATION_FAILED', 'empty_text')
    }

    const { item, duplicate, mediaRefCount } = await memoryItemService.captureTextExcerpt(
      {
        payload: {
          selectedText: normalized.selectedText,
          pageTitle: normalized.pageTitle,
          ...optionalProp('sourceUrl', normalized.sourceUrl),
          ...optionalProp('domain', normalized.domain),
          ...optionalProp('sourceLabel', normalized.sourceLabel)
        },
        clues: {
          title: normalized.title,
          titleSource: normalized.titleSource,
          ...optionalProp('note', normalized.note)
        },
        captureEntry: 'manual'
      },
      { enqueueExcerptMedia: true }
    )

    if (!duplicate) {
      void flashActionBadge('success')
      void bumpExcerptCaptureCount().catch(error => {
        logger.warn('Capture', '摘录计数更新失败', error)
      })
      void bumpMemoryVaultRevision().catch(error => {
        logger.warn('Capture', '库修订信号更新失败', error)
      })
    }

    flowOk('Capture', '手动录入摘录', startedAt, {
      id: item.id,
      entry: 'manual',
      textPreview: previewText(normalized.selectedText),
      hasNote: Boolean(normalized.note),
      duplicate,
      mediaRefCount,
      hasSourceUrl: Boolean(normalized.sourceUrl),
      hasSourceLabel: Boolean(normalized.sourceLabel)
    })
    if (import.meta.env.DEV) {
      reportLinkSuccess('local-save')
    }
    return { ok: true, item, duplicate }
  } catch (error) {
    flowFail('Capture', '手动录入摘录', startedAt, error)
    if (import.meta.env.DEV) {
      reportLinkFailure('local-save', error)
    }
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/** 捕获 Text Excerpt MemoryItem。 */
export async function handleCaptureTextExcerpt(
  payload: unknown
): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Capture', '捕获摘录')
  try {
    const input = parseCaptureTextExcerptPayload(payload)
    if (!isSavablePageUrl(input.sourceUrl)) {
      flowOk('Capture', '捕获摘录', startedAt, {
        ok: false,
        errorCode: 'CAPTURE_UNSAVABLE_PAGE'
      })
      return toErrorResponse('CAPTURE_UNSAVABLE_PAGE')
    }

    // 框选：先裁剪截图（失败不挡保存），再走原保存链
    // P2-05：确认层已传 regionPreviewDataUrl 时复用，保证确认/入库/回传同图
    let regionPreviewDataUrl: string | undefined
    let regionPreviewBytes: ArrayBuffer | undefined
    let regionPreviewMeta:
      | {
          width: number
          height: number
          byteSize: number
          mimeType: string
        }
      | undefined
    if (input.regionCapture) {
      const reused =
        typeof input.regionPreviewDataUrl === 'string'
          ? jpegDataUrlToBytes(input.regionPreviewDataUrl)
          : null
      if (reused && input.regionPreviewDataUrl) {
        regionPreviewDataUrl = input.regionPreviewDataUrl
        regionPreviewBytes = reused
        const rect = input.regionCapture.rect
        regionPreviewMeta = {
          width: Math.max(1, Math.round(rect.width)),
          height: Math.max(1, Math.round(rect.height)),
          byteSize: reused.byteLength,
          mimeType: 'image/jpeg'
        }
      } else {
        const crop = await captureVisibleTabRegionJpeg({
          rect: input.regionCapture.rect,
          viewport: input.regionCapture.viewport,
          expectedUrl: input.sourceUrl,
          ...optionalProp('windowId', input.windowId)
        })
        if (crop.ok) {
          regionPreviewDataUrl = crop.preview.dataUrl
          regionPreviewBytes = await crop.preview.blob.arrayBuffer()
          regionPreviewMeta = {
            width: crop.preview.width,
            height: crop.preview.height,
            byteSize: crop.preview.byteSize,
            mimeType: crop.preview.blob.type || 'image/jpeg'
          }
        } else {
          logger.info('RegionPreview', '框选裁剪失败不挡保存', { reason: crop.reason })
        }
      }
    }

    const { item, duplicate, mediaRefCount } = await memoryItemService.captureTextExcerpt(
      {
        payload: {
          selectedText: input.selectedText,
          sourceUrl: input.sourceUrl,
          pageTitle: input.pageTitle,
          contextBefore: input.contextBefore,
          contextAfter: input.contextAfter,
          ...optionalProp('anchor', input.anchor)
        },
        ...optionalProp('clues', input.note ? { note: input.note } : undefined),
        captureEntry: input.captureEntry ?? 'context_menu'
      },
      // 与手动摘录同口径：正文含 Markdown 图时入队本机媒体，禁止只存远程字面
      { enqueueExcerptMedia: true }
    )
    if (!duplicate) {
      void flashActionBadge('success')
      notifyExcerptCaptureSucceeded()
      void bumpExcerptCaptureCount().catch(error => {
        logger.warn('Capture', '摘录计数更新失败', error)
      })
      void bumpMemoryVaultRevision().catch(error => {
        logger.warn('Capture', '库修订信号更新失败', error)
      })
    }
    flowOk('Capture', '捕获摘录', startedAt, {
      id: item.id,
      entry: input.captureEntry ?? 'context_menu',
      textPreview: previewText(input.selectedText),
      hasNote: Boolean(input.note),
      duplicate,
      mediaRefCount,
      hasRegionCapture: Boolean(input.regionCapture),
      hasRegionPreview: Boolean(regionPreviewDataUrl)
    })
    if (!duplicate) {
      void capturePagePreviewOnSave({
        pageUrl: input.sourceUrl,
        ...optionalProp('windowId', input.windowId)
      }).catch(error => {
        logger.warn('PagePreview', '保存摘录后截图失败', error)
      })
    }

    // 非 duplicate 且裁剪成功 → 落 memory_region_previews；duplicate 只回传 dataUrl
    if (
      !duplicate &&
      input.regionCapture &&
      regionPreviewBytes &&
      regionPreviewMeta &&
      regionPreviewDataUrl
    ) {
      try {
        const ownerId = await getCurrentOwnerId()
        await regionPreviewRepository.put({
          id: item.id,
          ownerId,
          memoryItemId: item.id,
          bytes: regionPreviewBytes,
          mimeType: regionPreviewMeta.mimeType,
          byteSize: regionPreviewMeta.byteSize,
          width: regionPreviewMeta.width,
          height: regionPreviewMeta.height,
          capturedAt: new Date().toISOString(),
          rectCss: input.regionCapture.rect,
          viewport: input.regionCapture.viewport,
          devicePixelRatio: input.regionCapture.devicePixelRatio
        })
      } catch (error) {
        logger.warn('RegionPreview', '框选裁剪入库失败', error)
      }
    }

    if (import.meta.env.DEV) {
      reportLinkSuccess('local-save')
    }
    return {
      ok: true,
      item,
      ...(duplicate ? { duplicate: true as const } : {}),
      ...(regionPreviewDataUrl ? { regionPreviewDataUrl } : {})
    }
  } catch (error) {
    flowFail('Capture', '捕获摘录', startedAt, error)
    void flashActionBadge('error')
    if (import.meta.env.DEV) {
      reportLinkFailure('local-save', error)
    }
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/** 为返回列表中的摘录条目聚合最新存活批注原话与总数（best-effort，不阻塞主列表）。 */
async function collectNoteSummariesForListedItems(
  items: readonly { id: string; type: string; ownerId: string }[]
): Promise<Record<string, MemoryItemNoteSummary>> {
  const idsByOwner = new Map<string, Set<string>>()
  for (const item of items) {
    if (item.type !== 'text_excerpt' || !item.ownerId) {
      continue
    }
    const set = idsByOwner.get(item.ownerId)
    if (set) {
      set.add(item.id)
    } else {
      idsByOwner.set(item.ownerId, new Set([item.id]))
    }
  }
  if (idsByOwner.size === 0) {
    return {}
  }
  try {
    const merged: Record<string, MemoryItemNoteSummary> = {}
    await Promise.all(
      [...idsByOwner.entries()].map(async ([ownerId, idSet]) => {
        const entries = await noteEntryRepository.listByOwner(ownerId, { includeDeleted: false })
        Object.assign(merged, summarizeAliveNotesByMemoryItemId(entries, idSet))
      })
    )
    return merged
  } catch (error) {
    logger.warn('Memory', '聚合列表批注摘要失败，回退 clues.note', error)
    return {}
  }
}

/** 列出当前用户的 MemoryItem（UI 出口剥 embedding；支持 anchor='tail' 与 beforeCursor 向上续载）。 */
export async function handleListMemoryItems(payload: unknown): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '列出条目')
  try {
    const options = parseListMemoryItemsPayload(payload)
    const isTailOrPrev = options?.anchor === 'tail' || options?.beforeCursor != null
    if (isTailOrPrev) {
      const [tailPage, total] = await Promise.all([
        memoryItemService.listTailOrPrevPage({
          ...optionalProp('type', options?.type),
          ...optionalProp('limit', options?.limit),
          ...(options?.beforeCursor !== undefined ? { beforeCursor: options.beforeCursor } : {}),
          ...optionalProp('query', options?.query),
          ...optionalProp('sort', options?.sort)
        }),
        memoryItemService.countActive(options?.type, options?.query)
      ])
      const items = stripMemoryItemsEmbeddingsForUi(tailPage.items)
      const noteSummaries = await collectNoteSummariesForListedItems(items)
      flowOk('Memory', '列出条目', startedAt, {
        count: items.length,
        total,
        type: options?.type ?? null,
        limit: options?.limit ?? null,
        anchor: options?.anchor ?? null,
        hasBeforeCursor: Boolean(options?.beforeCursor),
        hasPrev: tailPage.hasPrev,
        hasQuery: Boolean(options?.query?.trim()),
        sort: options?.sort ?? 'newest'
      })
      return {
        ok: true,
        items,
        total,
        prevCursor: tailPage.prevCursor,
        hasPrev: tailPage.hasPrev,
        ...(Object.keys(noteSummaries).length > 0 ? { noteSummaries } : {})
      }
    }

    const [rawItems, total] = await Promise.all([
      memoryItemService.list({
        ...optionalProp('type', options?.type),
        ...optionalProp('limit', options?.limit),
        ...optionalProp('offset', options?.offset),
        ...optionalProp('query', options?.query),
        ...optionalProp('sort', options?.sort)
      }),
      memoryItemService.countActive(options?.type, options?.query)
    ])
    const items = stripMemoryItemsEmbeddingsForUi(rawItems)
    const noteSummaries = await collectNoteSummariesForListedItems(items)
    flowOk('Memory', '列出条目', startedAt, {
      count: items.length,
      total,
      type: options?.type ?? null,
      limit: options?.limit ?? null,
      offset: options?.offset ?? null,
      hasQuery: Boolean(options?.query?.trim()),
      sort: options?.sort ?? 'newest'
    })
    return {
      ok: true,
      items,
      total,
      ...(Object.keys(noteSummaries).length > 0 ? { noteSummaries } : {})
    }
  } catch (error) {
    flowFail('Memory', '列出条目', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/** 全部 tab 两路游标归并分页（全序 (savedAt DESC, id DESC)；UI 出口剥 embedding；支持 direction='backward' 尾页/向上续载）。 */
export async function handleListVaultUnionPage(
  payload: unknown
): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '分页归并全部并集')
  try {
    const options = parseListVaultUnionPagePayload(payload)
    const result = await listVaultUnionPage({
      ...optionalProp('limit', options?.limit),
      ...(options?.cursor !== undefined ? { cursor: options.cursor } : {}),
      ...optionalProp('sort', options?.sort),
      ...optionalProp('direction', options?.direction)
    })
    const items = stripMemoryItemsEmbeddingsForUi(result.items)
    const noteSummaries = await collectNoteSummariesForListedItems(items)
    flowOk('Memory', '分页归并全部并集', startedAt, {
      count: items.length,
      total: result.total,
      selectableExcerptCount: result.selectableExcerptCount,
      hasMore: result.hasMore,
      hasPrev: result.hasPrev,
      direction: options?.direction ?? 'forward',
      bookmarkCacheHit: result.bookmarkCacheHit,
      usedSavedAtIndex: result.usedSavedAtIndex,
      sort: options?.sort ?? 'newest'
    })
    return {
      ok: true,
      items,
      nextCursor: result.nextCursor,
      hasMore: result.hasMore,
      prevCursor: result.prevCursor,
      hasPrev: result.hasPrev,
      total: result.total,
      selectableExcerptCount: result.selectableExcerptCount,
      bookmarkStructureHash: result.bookmarkStructureHash,
      memoryUrlRevision: result.memoryUrlRevision,
      ...(Object.keys(noteSummaries).length > 0 ? { noteSummaries } : {})
    }
  } catch (error) {
    flowFail('Memory', '分页归并全部并集', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/** 全部/摘录 tab 批量全选：轻量游标分页返回活跃摘录 ID 列表。 */
export async function handleListSelectableExcerptIds(
  payload: unknown
): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '列出可选摘录 ID')
  try {
    const options = parseListSelectableExcerptIdsPayload(payload)
    const result = await listSelectableExcerptIds({
      ...optionalProp('limit', options?.limit),
      ...(options?.cursor !== undefined ? { cursor: options.cursor } : {}),
      ...optionalProp('sort', options?.sort)
    })
    flowOk('Memory', '列出可选摘录 ID', startedAt, {
      count: result.ids.length,
      total: result.total,
      selectableExcerptCount: result.selectableExcerptCount,
      hasMore: result.hasMore,
      usedSavedAtIndex: result.usedSavedAtIndex,
      sort: options?.sort ?? 'newest'
    })
    return {
      ok: true,
      ids: result.ids,
      nextCursor: result.nextCursor,
      hasMore: result.hasMore,
      selectableExcerptCount: result.selectableExcerptCount,
      total: result.total
    }
  } catch (error) {
    flowFail('Memory', '列出可选摘录 ID', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/**
 * 「已提炼」徽标轻量索引（仅 id + sourceUrl）。
 */
export async function handleListAutoExtractIndex(): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '列出 auto_extract 索引')
  try {
    const entries = await memoryItemService.listAutoExtractIndexEntries()
    flowOk('Memory', '列出 auto_extract 索引', startedAt, { count: entries.length })
    return { ok: true, entries }
  } catch (error) {
    flowFail('Memory', '列出 auto_extract 索引', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/**
 * Vault 全局关键词检索（Omnibox 本机打分线路）。
 * 打分得全集后再按 offset/limit 切片；total = 过滤后全集数；UI 出口剥 embedding。
 */
export async function handleSearchVaultItems(payload: unknown): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '金库关键词检索')
  try {
    const input = parseSearchVaultItemsPayload(payload)
    const result = await searchVaultByOmniboxKeyword({
      query: input.query,
      ...optionalProp('type', input.type),
      limit: input.limit,
      offset: input.offset,
      ...optionalProp('anchor', input.anchor)
    })
    const items = stripMemoryItemsEmbeddingsForUi(result.items)
    const noteSummaries = await collectNoteSummariesForListedItems(items)
    flowOk('Memory', '金库关键词检索', startedAt, {
      count: items.length,
      total: result.total,
      type: input.type ?? null,
      limit: input.limit,
      offset: input.offset,
      anchor: input.anchor ?? null,
      windowStartIndex: result.windowStartIndex,
      hasPrev: result.hasPrev,
      query: previewText(input.query)
    })
    return {
      ok: true,
      items,
      total: result.total,
      windowStartIndex: result.windowStartIndex,
      hasPrev: result.hasPrev,
      ...(Object.keys(noteSummaries).length > 0 ? { noteSummaries } : {})
    }
  } catch (error) {
    flowFail('Memory', '金库关键词检索', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/** 按 id 读取 MemoryItem。 */
export async function handleGetMemoryItem(payload: unknown): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '读取条目')
  try {
    const input = parseGetMemoryItemPayload(payload)
    const item = await memoryItemService.getById(input.id)
    if (!item) {
      flowOk('Memory', '读取条目', startedAt, { id: input.id, found: false })
      return toErrorResponse('MEMORY_NOT_FOUND')
    }
    flowOk('Memory', '读取条目', startedAt, { id: item.id, type: item.type, found: true })
    return { ok: true, item }
  } catch (error) {
    flowFail('Memory', '读取条目', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/** 软删 MemoryItem（摘录 / 书签；书签仅删 Yiveno 记忆，不动 Chrome，并写墓碑防同步复活）。 */
export async function handleDeleteMemoryItem(payload: unknown): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '删除条目')
  try {
    const input = parseDeleteMemoryItemPayload(payload)
    const existing = await memoryItemService.getById(input.id)
    if (!existing) {
      flowOk('Memory', '删除条目', startedAt, { id: input.id, found: false })
      return toErrorResponse('MEMORY_NOT_FOUND')
    }

    // 书签：先写墓碑再软删，避免「已软删、无墓碑」中间态被 sync/repair 复活
    if (existing.type === 'bookmark' && existing.payload.chromeBookmarkId) {
      await addChromeBookmarkDeleteTombstone(existing.payload.chromeBookmarkId)
    }

    const item = await memoryItemService.softDelete(input.id, { existing })
    if (!item) {
      flowOk('Memory', '删除条目', startedAt, { id: input.id, found: false })
      return toErrorResponse('MEMORY_NOT_FOUND')
    }

    invalidateBookmarkSyncAlignmentCache()
    invalidateBookmarkVaultTreeOnChromeChange()
    if (input.suppressVaultRevisionBump !== true) {
      void bumpMemoryVaultRevision().catch(error => {
        logger.warn('Memory', '库修订信号更新失败', error)
      })
    }
    // 框选裁剪：best-effort 顺带删，失败不挡删除响应
    void regionPreviewRepository.deleteByMemoryItemId(item.id).catch(error => {
      logger.warn('RegionPreview', '删除条目后清框选裁剪失败', error)
    })
    flowOk('Memory', '删除条目', startedAt, {
      id: item.id,
      type: item.type,
      suppressVaultRevisionBump: input.suppressVaultRevisionBump === true
    })
    return { ok: true, item }
  } catch (error) {
    flowFail('Memory', '删除条目', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/** 批量软删 MemoryItem（分块单事务；书签先批量写墓碑再软删；批内可抑制 vaultRevision bump）。 */
export async function handleDeleteMemoryItemsBatch(
  payload: unknown
): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '批量删除条目')
  try {
    const input = parseDeleteMemoryItemsBatchPayload(payload)
    const result = await memoryItemService.softDeleteMany(input.ids, {
      ...optionalProp('totalCountHint', input.totalCountHint),
      writeBookmarkTombstones: true,
      deleteRegionPreviews: true
    })

    if (result.newlyDeletedCount > 0) {
      invalidateBookmarkSyncAlignmentCache()
      invalidateBookmarkVaultTreeOnChromeChange()
      if (input.suppressVaultRevisionBump !== true) {
        void bumpMemoryVaultRevision().catch(error => {
          logger.warn('Memory', '库修订信号更新失败', error)
        })
      }
    }

    if (result.failedIds.length > 0) {
      logger.warn('Memory', '批量删除部分或全部条目失败', {
        requested: input.ids.length,
        deleted: result.deletedIds.length,
        notFound: result.notFoundIds.length,
        failed: result.failedIds.length,
        sampleFailedIds: result.failedIds.slice(0, 5)
      })
    }

    flowOk('Memory', '批量删除条目', startedAt, {
      requested: input.ids.length,
      deleted: result.deletedIds.length,
      newlyDeleted: result.newlyDeletedCount,
      notFound: result.notFoundIds.length,
      failed: result.failedIds.length,
      suppressVaultRevisionBump: input.suppressVaultRevisionBump === true
    })
    return {
      ok: true,
      deletedIds: result.deletedIds,
      notFoundIds: result.notFoundIds,
      failedIds: result.failedIds
    }
  } catch (error) {
    flowFail('Memory', '批量删除条目', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/** all-matching：按筛选描述符 + 排除集 + 水位计数（构成仅摘录）。 */
export async function handleCountVaultBatchSelection(
  payload: unknown
): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '批量选中计数')
  try {
    const input = parseCountVaultBatchSelectionPayload(payload)
    const revisionCheck = await assertVaultBatchSnapshotRevision(input.snapshot)
    if (!revisionCheck.ok) {
      flowOk('Memory', '批量选中计数', startedAt, { ok: false, reason: revisionCheck.reason })
      return toErrorResponse('MEMORY_OPERATION_FAILED', new Error(revisionCheck.reason))
    }
    const count = await countVaultBatchMatchingSelection(input)
    flowOk('Memory', '批量选中计数', startedAt, { count })
    return { ok: true, count, excerpts: count, bookmarks: 0 }
  } catch (error) {
    flowFail('Memory', '批量选中计数', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/** all-matching：扫一页匹配 id 并 softDeleteMany，回真实进度游标。 */
export async function handleDeleteVaultBatchSelectionChunk(
  payload: unknown
): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '批量选中分块删除')
  try {
    const input = parseDeleteVaultBatchSelectionChunkPayload(payload)
    const revisionCheck = await assertVaultBatchSnapshotRevision(input.selection.snapshot)
    if (!revisionCheck.ok) {
      flowOk('Memory', '批量选中分块删除', startedAt, { ok: false, reason: revisionCheck.reason })
      return toErrorResponse('MEMORY_OPERATION_FAILED', new Error(revisionCheck.reason))
    }

    const isSearch = input.selection.filter.query.trim().length > 0
    const page = await listNextVaultBatchSelectionIdChunk({
      selection: input.selection,
      browseCursor: input.browseCursor ?? null,
      // 搜索删除：恒 offset 0 重扫（删块后序列左移，推进 offset 会跳删）
      searchOffset: isSearch ? 0 : (input.searchOffset ?? 0),
      ...(isSearch ? { destructiveSearchRescan: true } : {}),
      ...optionalProp('limit', input.limit)
    })

    if (page.ids.length === 0) {
      flowOk('Memory', '批量选中分块删除', startedAt, {
        scanned: 0,
        hasMore: page.hasMore
      })
      return {
        ok: true,
        deletedIds: [],
        notFoundIds: [],
        failedIds: [],
        browseCursor: page.browseCursor,
        searchOffset: page.searchOffset,
        hasMore: page.hasMore,
        scannedCount: 0
      }
    }

    const result = await memoryItemService.softDeleteMany(page.ids, {
      ...optionalProp('totalCountHint', input.totalCountHint),
      writeBookmarkTombstones: true,
      deleteRegionPreviews: true
    })

    if (result.newlyDeletedCount > 0) {
      invalidateBookmarkSyncAlignmentCache()
      invalidateBookmarkVaultTreeOnChromeChange()
      if (input.suppressVaultRevisionBump !== true) {
        void bumpMemoryVaultRevision().catch(error => {
          logger.warn('Memory', '库修订信号更新失败', error)
        })
      }
    }

    flowOk('Memory', '批量选中分块删除', startedAt, {
      scanned: page.ids.length,
      deleted: result.deletedIds.length,
      notFound: result.notFoundIds.length,
      failed: result.failedIds.length,
      hasMore: page.hasMore
    })
    return {
      ok: true,
      deletedIds: result.deletedIds,
      notFoundIds: result.notFoundIds,
      failedIds: result.failedIds,
      browseCursor: page.browseCursor,
      searchOffset: page.searchOffset,
      hasMore: page.hasMore,
      scannedCount: page.ids.length
    }
  } catch (error) {
    flowFail('Memory', '批量选中分块删除', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/** 批删收尾：统一 bump 一次 vaultRevision。 */
export async function handleBumpMemoryVaultRevision(): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '库修订信号')
  try {
    bumpMemoryUrlRevision()
    const revision = await bumpMemoryVaultRevision()
    flowOk('Memory', '库修订信号', startedAt, { revision })
    return { ok: true, revision }
  } catch (error) {
    flowFail('Memory', '库修订信号', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/**
 * 手动摘录弹窗轻量命题标题（经 Worker enrichment/title；失败回 MEMORY_OPERATION_FAILED）。
 * UI 经 background-client，不直连 infrastructure/ai。
 */
export async function handleCompleteManualExcerptTitle(
  payload: unknown
): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '轻量命题标题')
  try {
    const input = parseCompleteManualExcerptTitlePayload(payload)
    const settings = await getUserSettings()
    if (!settings.aiFeaturesEnabled) {
      flowOk('Memory', '轻量命题标题', startedAt, { ok: false, reason: 'ai_off' })
      return toErrorResponse('MEMORY_OPERATION_FAILED', new Error('ai_off'))
    }
    // SW 禁止动态 import()；标题 client 须静态导入（见 sw-no-dynamic-import 契约）。
    const result = await requestMemoryTitleComplete({
      text: input.text,
      ...optionalProp('url', input.url),
      ...optionalProp('domain', input.domain),
      ...optionalProp('sourceLabel', input.sourceLabel)
    })
    flowOk('Memory', '轻量命题标题', startedAt, {
      titlePreview: result.title.slice(0, 48),
      textLength: input.text.length
    })
    return { ok: true, title: result.title }
  } catch (error) {
    flowFail('Memory', '轻量命题标题', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/** 兼容：非空附注追加时间轴节点并刷新投影。 */
/** 更新手动摘录正式标题（titleSource=user）。 */
export async function handleUpdateMemoryTitle(payload: unknown): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '更新摘录标题')
  try {
    const input = parseUpdateMemoryTitlePayload(payload)
    const item = await memoryItemService.updateTitle(input.id, input.title)
    if (!item) {
      flowOk('Memory', '更新摘录标题', startedAt, { id: input.id, found: false })
      return toErrorResponse('MEMORY_NOT_FOUND')
    }
    void bumpMemoryVaultRevision().catch(error => {
      logger.warn('Memory', '库修订信号更新失败', error)
    })
    flowOk('Memory', '更新摘录标题', startedAt, {
      id: item.id,
      titleLength: input.title.trim().length
    })
    return { ok: true, item }
  } catch (error) {
    flowFail('Memory', '更新摘录标题', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

export async function handleUpdateMemoryNote(payload: unknown): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '更新附注')
  try {
    const input = parseUpdateMemoryNotePayload(payload)
    const item = await memoryItemService.updateNote(input.id, input.note)
    if (!item) {
      flowOk('Memory', '更新附注', startedAt, { id: input.id, found: false })
      return toErrorResponse('MEMORY_NOT_FOUND')
    }
    invalidateBookmarkSyncAlignmentCache()
    invalidateBookmarkVaultTreeOnChromeChange()
    flowOk('Memory', '更新附注', startedAt, {
      id: item.id,
      noteLength: input.note.trim().length
    })
    return { ok: true, item }
  } catch (error) {
    if (error instanceof BookmarkNoteLimitError || error instanceof NoteEntryLimitError) {
      flowFail('Memory', '更新附注', startedAt, error)
      return toErrorResponse('MEMORY_NOTE_TOO_LONG', error)
    }
    // wire Zod max(5000) 先于 service：映射 MEMORY_NOTE_TOO_LONG（禁止落成 MEMORY_OPERATION_FAILED）
    if (error instanceof ZodError) {
      const noteTooLong = error.issues.some(
        issue =>
          (issue.path.includes('note') || issue.path.includes('body')) && issue.code === 'too_big'
      )
      if (noteTooLong) {
        flowFail('Memory', '更新附注', startedAt, error)
        return toErrorResponse('MEMORY_NOTE_TOO_LONG', error)
      }
    }
    flowFail('Memory', '更新附注', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/** 列出条目存活附注时间轴。 */
export async function handleListNoteEntries(payload: unknown): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '列出附注时间轴')
  try {
    const input = parseListNoteEntriesPayload(payload)
    const entries = await memoryItemService.listNoteEntries(input.memoryItemId)
    if (entries == null) {
      flowOk('Memory', '列出附注时间轴', startedAt, { id: input.memoryItemId, found: false })
      return toErrorResponse('MEMORY_NOT_FOUND')
    }
    flowOk('Memory', '列出附注时间轴', startedAt, {
      id: input.memoryItemId,
      count: entries.length
    })
    return { ok: true, noteEntries: entries }
  } catch (error) {
    flowFail('Memory', '列出附注时间轴', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/** 详情追加时间轴节点。 */
export async function handleAddNoteEntry(payload: unknown): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '追加附注节点')
  try {
    const input = parseAddNoteEntryPayload(payload)
    const existing = await memoryItemService.getById(input.memoryItemId)
    if (!existing) {
      flowOk('Memory', '追加附注节点', startedAt, { id: input.memoryItemId, found: false })
      return toErrorResponse('MEMORY_NOT_FOUND')
    }
    if (existing.type === 'bookmark') {
      const url = existing.payload.url?.trim()
      if (!url) {
        return toErrorResponse('MEMORY_OPERATION_FAILED')
      }
      await appendNoteEntry({
        ownerId: existing.ownerId,
        anchor: { kind: 'bookmark_url', url },
        body: input.body,
        origin: 'user_detail'
      })
    } else {
      await appendNoteEntry({
        ownerId: existing.ownerId,
        anchor: { kind: 'memory_item', memoryItemId: existing.id },
        body: input.body,
        origin: 'user_detail'
      })
    }
    invalidateBookmarkSyncAlignmentCache()
    invalidateBookmarkVaultTreeOnChromeChange()
    const item = await memoryItemService.getById(input.memoryItemId)
    if (!item) {
      return toErrorResponse('MEMORY_NOT_FOUND')
    }
    flowOk('Memory', '追加附注节点', startedAt, { id: item.id })
    return { ok: true, item }
  } catch (error) {
    if (error instanceof NoteEntryLimitError || error instanceof BookmarkNoteLimitError) {
      flowFail('Memory', '追加附注节点', startedAt, error)
      return toErrorResponse('MEMORY_NOTE_TOO_LONG', error)
    }
    if (error instanceof ZodError) {
      const tooBig = error.issues.some(
        issue => issue.path.includes('body') && issue.code === 'too_big'
      )
      if (tooBig) {
        flowFail('Memory', '追加附注节点', startedAt, error)
        return toErrorResponse('MEMORY_NOTE_TOO_LONG', error)
      }
    }
    flowFail('Memory', '追加附注节点', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/** 编辑时间轴节点正文。 */
export async function handleUpdateNoteEntry(payload: unknown): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '编辑附注节点')
  try {
    const input = parseUpdateNoteEntryPayload(payload)
    const item = await memoryItemService.updateNoteEntry({
      memoryItemId: input.memoryItemId,
      noteEntryId: input.noteEntryId,
      body: input.body
    })
    if (!item) {
      flowOk('Memory', '编辑附注节点', startedAt, { id: input.memoryItemId, found: false })
      return toErrorResponse('MEMORY_NOT_FOUND')
    }
    invalidateBookmarkSyncAlignmentCache()
    invalidateBookmarkVaultTreeOnChromeChange()
    flowOk('Memory', '编辑附注节点', startedAt, { id: item.id, noteEntryId: input.noteEntryId })
    return { ok: true, item }
  } catch (error) {
    if (error instanceof NoteEntryLimitError || error instanceof BookmarkNoteLimitError) {
      flowFail('Memory', '编辑附注节点', startedAt, error)
      return toErrorResponse('MEMORY_NOTE_TOO_LONG', error)
    }
    flowFail('Memory', '编辑附注节点', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/** 删除时间轴节点（墓碑）。 */
export async function handleDeleteNoteEntry(payload: unknown): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '删除附注节点')
  try {
    const input = parseDeleteNoteEntryPayload(payload)
    const item = await memoryItemService.deleteNoteEntryForItem({
      memoryItemId: input.memoryItemId,
      noteEntryId: input.noteEntryId
    })
    if (!item) {
      flowOk('Memory', '删除附注节点', startedAt, { id: input.memoryItemId, found: false })
      return toErrorResponse('MEMORY_NOT_FOUND')
    }
    invalidateBookmarkSyncAlignmentCache()
    invalidateBookmarkVaultTreeOnChromeChange()
    flowOk('Memory', '删除附注节点', startedAt, { id: item.id, noteEntryId: input.noteEntryId })
    return { ok: true, item }
  } catch (error) {
    flowFail('Memory', '删除附注节点', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/** 记录 MemoryItem 打开（行为信号）；实现见 application/memory/record-memory-open。 */
export async function handleRecordMemoryOpen(payload: unknown): Promise<MemoryBackgroundResponse> {
  return recordMemoryOpen(payload)
}

/** 悬停浮层：取本机预览并编成 data URL（无则 PAGE_PREVIEW_NOT_FOUND，UI 走骨架）。 */
export async function handleGetPagePreview(payload: unknown): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('PagePreview', '读取预览')
  try {
    const input = parseGetPagePreviewPayload(payload)
    const urlKey = normalizePagePreviewUrlKey(input.url)
    if (!urlKey) {
      flowOk('PagePreview', '读取预览', startedAt, { found: false, reason: 'bad_url' })
      return toErrorResponse('PAGE_PREVIEW_NOT_FOUND')
    }
    const ownerId = await getCurrentOwnerId()
    // IDB 仍是 ArrayBuffer；消息通道 JSON 序列化，须编 data URL 再回传
    const record = await pagePreviewRepository.getAndTouchShownBytes(ownerId, urlKey)
    if (!record) {
      flowOk('PagePreview', '读取预览', startedAt, { found: false })
      return toErrorResponse('PAGE_PREVIEW_NOT_FOUND')
    }
    const dataUrl = bytesToDataUrl(record.bytes, record.mimeType)
    if (!dataUrl) {
      flowOk('PagePreview', '读取预览', startedAt, { found: false, reason: 'empty_bytes' })
      return toErrorResponse('PAGE_PREVIEW_NOT_FOUND')
    }
    flowOk('PagePreview', '读取预览', startedAt, {
      found: true,
      byteSize: record.byteSize,
      width: record.width
    })
    return {
      ok: true,
      dataUrl,
      width: record.width,
      height: record.height
    }
  } catch (error) {
    flowFail('PagePreview', '读取预览', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/** 读取本机框选裁剪预览（无则 PAGE_PREVIEW_NOT_FOUND）。 */
export async function handleGetRegionPreview(payload: unknown): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('RegionPreview', '读取框选裁剪')
  try {
    const input = parseGetRegionPreviewPayload(payload)
    const ownerId = await getCurrentOwnerId()
    const record = await regionPreviewRepository.getByMemoryItemId(ownerId, input.memoryItemId)
    if (!record) {
      flowOk('RegionPreview', '读取框选裁剪', startedAt, {
        memoryItemId: input.memoryItemId,
        found: false
      })
      return toErrorResponse('PAGE_PREVIEW_NOT_FOUND')
    }
    const dataUrl = bytesToDataUrl(record.bytes, record.mimeType)
    flowOk('RegionPreview', '读取框选裁剪', startedAt, {
      memoryItemId: input.memoryItemId,
      found: true,
      width: record.width,
      height: record.height
    })
    return {
      ok: true,
      dataUrl,
      width: record.width,
      height: record.height
    }
  } catch (error) {
    flowFail('RegionPreview', '读取框选裁剪', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/**
 * 框选确认层：保存前裁剪预览（只回传 dataUrl，不入库）。
 * 失败返回 crop 分类 reason；调用方失败不挡确认层。
 */
export async function handleCaptureRegionPreview(
  payload: unknown
): Promise<CaptureRegionPreviewResponse> {
  const startedAt = flowStart('RegionPreview', '框选确认层预览裁剪')
  try {
    const input = parseCaptureRegionPreviewPayload(payload)
    const crop = await captureVisibleTabRegionJpeg({
      rect: input.rect,
      viewport: input.viewport,
      expectedUrl: input.expectedUrl,
      ...optionalProp('windowId', input.windowId)
    })
    if (crop.ok) {
      flowOk('RegionPreview', '框选确认层预览裁剪', startedAt, {
        width: crop.preview.width,
        height: crop.preview.height
      })
      return { ok: true, dataUrl: crop.preview.dataUrl }
    }
    flowOk('RegionPreview', '框选确认层预览裁剪', startedAt, {
      ok: false,
      reason: crop.reason
    })
    return { ok: false, reason: crop.reason }
  } catch (error) {
    flowFail('RegionPreview', '框选确认层预览裁剪', startedAt, error)
    return { ok: false, reason: 'capture_empty' }
  }
}

/** 记录否定反馈（dismissCount）。 */
export async function handleRecordRecallDismiss(
  payload: unknown
): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '记录否定反馈')
  try {
    const input = parseRecordRecallDismissPayload(payload)
    const updated = await memoryItemService.recordDismiss(input.ids)
    flowOk('Memory', '记录否定反馈', startedAt, {
      idCount: input.ids.length,
      updated
    })
    return { ok: true, updated }
  } catch (error) {
    flowFail('Memory', '记录否定反馈', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/** 记录 settled 正例（settledCount · §7.2）。 */
export async function handleRecordRecallSettle(
  payload: unknown
): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '记录 settled')
  try {
    const input = parseRecordRecallSettlePayload(payload)
    const item = await memoryItemService.recordSettle(input.id)
    if (!item) {
      flowOk('Memory', '记录 settled', startedAt, { reason: 'not_found', id: input.id })
      return toErrorResponse('MEMORY_NOT_FOUND')
    }
    flowOk('Memory', '记录 settled', startedAt, {
      id: item.id,
      settledCount: item.clues.settledCount ?? null
    })
    return { ok: true, item }
  } catch (error) {
    flowFail('Memory', '记录 settled', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/** 多选导出 detail export（§5.10.4；≥1 条；支持 ids 或 all-matching selection）。 */
export async function handleExportDetailExport(
  payload: unknown
): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '导出 detail export')
  try {
    const input = parseExportDetailExportPayload(payload)
    let ids = input.ids ?? []
    if (ids.length === 0 && input.selection) {
      const revisionCheck = await assertVaultBatchSnapshotRevision(input.selection.snapshot)
      if (!revisionCheck.ok) {
        flowOk('Memory', '导出 detail export', startedAt, {
          ok: false,
          reason: revisionCheck.reason
        })
        return toErrorResponse('DETAIL_EXPORT_OPERATION_FAILED', new Error(revisionCheck.reason))
      }
      const resolved = await resolveAllVaultBatchSelectionIds(input.selection)
      ids = resolved.ids
    }
    if (ids.length < 1) {
      return toErrorResponse('DETAIL_EXPORT_OPERATION_FAILED', new Error('empty_selection'))
    }
    const result = await exportDetailExport(ids)
    flowOk('Memory', '导出 detail export', startedAt, {
      itemCount: result.pack.items.length,
      imageCount: result.imageCount,
      missingImageCount: result.missingImageCount,
      zip: Boolean(result.zipBase64)
    })
    return {
      ok: true,
      pack: result.pack,
      markdown: result.markdown,
      clipboardMarkdown: result.clipboardMarkdown,
      ...(result.zipBase64 ? { zipBase64: result.zipBase64 } : {}),
      downloadFileName: result.downloadFileName,
      imageCount: result.imageCount,
      missingImageCount: result.missingImageCount
    }
  } catch (error) {
    if (error instanceof DetailExportError) {
      flowFail('Memory', '导出 detail export', startedAt, error)
      return toErrorResponse(error.errorCode, error)
    }
    flowFail('Memory', '导出 detail export', startedAt, error)
    return toErrorResponse('DETAIL_EXPORT_OPERATION_FAILED', error)
  }
}

/**
 * 手动重试 / 手动保存 http 图：
 * failed → pending；blocked_unsafe+http_not_auto_fetched → pending；踢队列；不等待抓取。
 */
export async function handleRetryExcerptMediaRef(
  payload: unknown
): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '重试摘录媒体')
  try {
    const input = parseRetryExcerptMediaRefPayload(payload)
    const existing = await memoryMediaRepository.getRef(input.refId)
    if (!existing) {
      flowOk('Memory', '重试摘录媒体', startedAt, {
        ok: false,
        errorCode: 'EXCERPT_MEDIA_REF_NOT_FOUND'
      })
      return toErrorResponse('EXCERPT_MEDIA_REF_NOT_FOUND')
    }
    const canRetry =
      existing.status === 'failed' ||
      existing.status === 'cloud_failed' ||
      (existing.status === 'blocked_unsafe' && existing.failureCode === 'http_not_auto_fetched')
    if (!canRetry) {
      flowOk('Memory', '重试摘录媒体', startedAt, {
        ok: false,
        errorCode: 'EXCERPT_MEDIA_REF_NOT_RETRYABLE',
        status: existing.status,
        failureCode: existing.failureCode
      })
      return toErrorResponse('EXCERPT_MEDIA_REF_NOT_RETRYABLE')
    }
    const requeued =
      existing.status === 'cloud_failed'
        ? await memoryMediaRepository.requeueCloudFailedRef(input.refId)
        : await memoryMediaRepository.requeueFailedRef(input.refId)
    if (!requeued) {
      flowOk('Memory', '重试摘录媒体', startedAt, {
        ok: false,
        errorCode: 'EXCERPT_MEDIA_REF_NOT_RETRYABLE'
      })
      return toErrorResponse('EXCERPT_MEDIA_REF_NOT_RETRYABLE')
    }
    if (existing.status === 'cloud_failed') {
      kickMediaDownloadQueue({ memoryItemId: existing.memoryItemId })
    } else {
      kickExcerptMediaQueue()
    }
    flowOk('Memory', '重试摘录媒体', startedAt, { refId: input.refId, requeued: true })
    return { ok: true, requeued: true }
  } catch (error) {
    flowFail('Memory', '重试摘录媒体', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/** 存量摘录媒体盘点（只读、无网络）。 */
export async function handleGetExcerptMediaRepairInventory(
  payload: unknown
): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '存量媒体盘点')
  try {
    const input = parseGetExcerptMediaRepairInventoryPayload(payload)
    const result = await getExcerptMediaRepairInventory({
      ...optionalProp('forceRefresh', input.forceRefresh)
    })
    flowOk('Memory', '存量媒体盘点', startedAt, result)
    return { ok: true, ...result }
  } catch (error) {
    flowFail('Memory', '存量媒体盘点', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/** 启动存量一键修复。 */
export async function handleStartExcerptMediaRepair(): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '存量媒体一键修复')
  try {
    const result = await startExcerptMediaRepair()
    if (!result.started && result.reason === 'already_running') {
      flowOk('Memory', '存量媒体一键修复', startedAt, {
        ok: false,
        errorCode: 'EXCERPT_MEDIA_REPAIR_BUSY'
      })
      return toErrorResponse('EXCERPT_MEDIA_REPAIR_BUSY')
    }
    flowOk('Memory', '存量媒体一键修复', startedAt, result)
    return { ok: true, ...result }
  } catch (error) {
    flowFail('Memory', '存量媒体一键修复', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/** 一键修复进度。 */
export async function handleGetExcerptMediaRepairProgress(): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '存量媒体修复进度')
  try {
    const result = await getExcerptMediaRepairProgress()
    flowOk('Memory', '存量媒体修复进度', startedAt, {
      status: result.status,
      remaining: result.remaining,
      completed: result.completed,
      failed: result.failed
    })
    return { ok: true, ...result }
  } catch (error) {
    flowFail('Memory', '存量媒体修复进度', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/** 取消一键修复。 */
export async function handleCancelExcerptMediaRepair(): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '取消存量媒体修复')
  try {
    const result = await cancelExcerptMediaRepair()
    flowOk('Memory', '取消存量媒体修复', startedAt, result)
    return { ok: true, ...result }
  } catch (error) {
    flowFail('Memory', '取消存量媒体修复', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/** 本机媒体用量。 */
export async function handleGetMemoryMediaUsage(): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '读媒体用量')
  try {
    const result = await getMemoryMediaUsage()
    flowOk('Memory', '读媒体用量', startedAt, {
      totalBytes: result.totalBytes,
      blobCount: result.blobCount,
      overSoftQuota: result.overSoftQuota
    })
    return { ok: true, ...result }
  } catch (error) {
    flowFail('Memory', '读媒体用量', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}

/** 踢云字节下拉队列（详情优先）。 */
export async function handleKickMediaByteDownload(
  payload: unknown
): Promise<MemoryBackgroundResponse> {
  const memoryItemId =
    payload &&
    typeof payload === 'object' &&
    'memoryItemId' in payload &&
    typeof (payload as { memoryItemId: unknown }).memoryItemId === 'string'
      ? (payload as { memoryItemId: string }).memoryItemId.trim()
      : undefined
  kickMediaDownloadQueue(memoryItemId ? { memoryItemId } : undefined)
  return { ok: true }
}

/** 清理 page preview 可重建缓存。 */
export async function handleClearPagePreviewCache(): Promise<MemoryBackgroundResponse> {
  const startedAt = flowStart('Memory', '清理 page preview')
  try {
    const result = await clearPagePreviewCacheForCurrentOwner()
    flowOk('Memory', '清理 page preview', startedAt, result)
    return { ok: true, ...result }
  } catch (error) {
    flowFail('Memory', '清理 page preview', startedAt, error)
    return toErrorResponse('MEMORY_OPERATION_FAILED', error)
  }
}
