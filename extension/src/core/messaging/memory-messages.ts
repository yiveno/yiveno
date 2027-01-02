import { z } from 'zod'

import { CaptureEntrySchema } from '@/core/memory/capture-entry'
import { SupportedMemoryItemTypeSchema } from '@/core/memory/memory-item-type'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { MemoryItemNoteSummary, NoteEntry } from '@/core/memory/note-entry'
import { HighlightAnchorSchema } from '@/core/memory/payload'
import type { VaultUnionCursor, VaultUnionKey } from '@/core/memory/vault-union-cursor-merge'
import type { CaptureEchoUiPresentation } from '@/core/recall/capture-echo-ui'
import type { DetailExport } from '@/core/recall/detail-export'
import { RECALL_RESULT_POOL_LIMIT } from '@/core/recall/build-recall-result'
import type { BackgroundMessageScope } from '@/core/messaging/constants'
import { CAPTURE_ECHO_SELECTED_TEXT_MAX } from '@/core/messaging/capture-echo-limits'

/** 金库批量 all-matching 筛选描述符（可序列化，SW 重放同口径）。 */
const vaultBatchFilterDescriptorSchema = z.object({
  filter: z.enum(['all', 'text_excerpt']),
  query: z.string().max(200),
  sort: z.enum(['newest', 'oldest'])
})

/** 全选快照水位。 */
const vaultBatchSelectionSnapshotSchema = z.object({
  vaultRevision: z.number().int().nonnegative(),
  capturedAt: z.iso.datetime()
})

/** all-matching 选中态 wire（描述符 + 排除集 + 水位）。 */
const vaultBatchAllMatchingSelectionSchema = z.object({
  filter: vaultBatchFilterDescriptorSchema,
  excludedIds: z.array(z.uuid()).max(50_000),
  snapshot: vaultBatchSelectionSnapshotSchema
})

const exportDetailExportPayloadSchema = z
  .object({
    ids: z.array(z.uuid()).min(1).optional(),
    selection: vaultBatchAllMatchingSelectionSchema.optional()
  })
  .refine(value => (value.ids?.length ?? 0) > 0 || value.selection != null, {
    message: 'ids_or_selection_required'
  })

/** 计数 / 分块删：all-matching 描述符。 */
const countVaultBatchSelectionPayloadSchema = vaultBatchAllMatchingSelectionSchema

const deleteVaultBatchSelectionChunkPayloadSchema = z.object({
  selection: vaultBatchAllMatchingSelectionSchema,
  /** 浏览态游标；搜索态用 searchOffset。 */
  browseCursor: z
    .object({
      savedAt: z.string().min(1),
      id: z.string().uuid()
    })
    .nullable()
    .optional(),
  searchOffset: z.number().int().nonnegative().optional(),
  limit: z.number().int().positive().max(2000).optional(),
  suppressVaultRevisionBump: z.boolean().optional(),
  totalCountHint: z.number().int().positive().max(100_000).optional()
})

/** 保存时截预览：调用方 / sender.tab 透传的窗与标签（SW 无可靠 currentWindow）。 */
const capturePreviewTabContextSchema = {
  tabId: z.number().int().positive().optional(),
  windowId: z.number().int().nonnegative().optional()
}

/** 框选几何：CSS viewport 矩形 + viewport 尺寸 + DPR（裁剪换算用；禁止 DPR 直乘位图）。 */
const regionCaptureGeometrySchema = z.object({
  rect: z.object({
    x: z.number(),
    y: z.number(),
    width: z.number().positive(),
    height: z.number().positive()
  }),
  viewport: z.object({
    width: z.number().positive(),
    height: z.number().positive()
  }),
  devicePixelRatio: z.number().positive()
})

const captureTextExcerptPayloadSchema = z.object({
  selectedText: z.string().min(1),
  sourceUrl: z.url(),
  pageTitle: z.string(),
  contextBefore: z.string().optional(),
  contextAfter: z.string().optional(),
  /** 捕获侧原位锚点（三件套 + normVersion；可选，不含 textFragment）。 */
  anchor: HighlightAnchorSchema.optional(),
  /** 用户附注（写入 clues.note；非独立 note 类型）。 */
  note: z.string().trim().max(500).optional(),
  captureEntry: CaptureEntrySchema.optional(),
  /** 框选保存：携带裁剪几何；无此字段时行为与划词保存一致。 */
  regionCapture: regionCaptureGeometrySchema.optional(),
  /**
   * P2-05：确认层已裁 JPEG dataUrl；有则与入库/回传一致（禁止保存时再截造成不一致）。
   * 须为 image/jpeg data URL；非法时忽略并回退现场裁剪。
   */
  regionPreviewDataUrl: z
    .string()
    .regex(/^data:image\/jpeg;base64,/i)
    .max(8_000_000)
    .optional(),
  ...capturePreviewTabContextSchema
})

/** Vault 手动录入摘录：正文 + 可选来源说明或链接 + 可选附注（clues.note）+ 可选标题。 */
const captureManualTextExcerptPayloadSchema = z.object({
  text: z.string().min(1),
  source: z.string().max(200).optional(),
  /** 用户附注（写入 clues.note；口径与划选摘录一致）。 */
  note: z.string().trim().max(500).optional(),
  /**
   * 可选标题；配合 titleSource：
   * - 空 → 派生 + 异步补生成（derived）
   * - 非空 + llm → 弹窗已生成未改
   * - 非空 + user / 缺省 → 用户锁定
   */
  title: z.string().trim().max(80).optional(),
  titleSource: z.enum(['derived', 'llm', 'user']).optional()
})

const memoryItemUpdatedAtCursorSchema = z.object({
  updatedAt: z.string().min(1),
  id: z.string().min(1)
})

const listMemoryItemsPayloadSchema = z
  .object({
    type: SupportedMemoryItemTypeSchema.optional(),
    limit: z.number().int().positive().max(500).optional(),
    /** 跳过前 N 条活条目后再取 limit（软删不占名额；默认 0）。 */
    offset: z.number().int().nonnegative().optional(),
    /** 全库子串过滤（标题/正文/附注/URL；空=不过滤）。 */
    query: z.string().trim().max(200).optional(),
    /** 按 updatedAt：newest=倒序（默认）· oldest=正序。 */
    sort: z.enum(['newest', 'oldest']).optional(), // newest=最新在前 · oldest=最早在前
    /** 锚点：head=正常从头翻页（默认）；tail=反向索引直达尾页 N 条。 */
    anchor: z.enum(['head', 'tail']).optional(),
    /** 向上续载游标（严格位于该 (updatedAt, id) 之前的上一页；返回 items 保持正向顺序）。 */
    beforeCursor: memoryItemUpdatedAtCursorSchema.nullable().optional()
  })
  .optional()

const vaultUnionKeySchema = z.object({
  savedAt: z.string().min(1),
  id: z.string().min(1)
})

const vaultUnionCursorSchema = z.object({
  memoryCursor: vaultUnionKeySchema.nullable(),
  bookmarkCursor: vaultUnionKeySchema.nullable(),
  memoryExhausted: z.boolean().optional(),
  bookmarkExhausted: z.boolean().optional()
})

/** 全部 tab 两路游标归并分页参数（默认 limit=100、sort=newest；上限 500 保证单页 < 1MB）。 */
const listVaultUnionPagePayloadSchema = z
  .object({
    limit: z.number().int().positive().max(500).optional(),
    cursor: vaultUnionCursorSchema.nullable().optional(),
    sort: z.enum(['newest', 'oldest']).optional(),
    /** forward=正向续载（默认）；backward=尾页直达或向上续载（返回 items 已恢复正向顺序）。 */
    direction: z.enum(['forward', 'backward']).optional()
  })
  .optional()

/** 全部/摘录 tab 可选摘录 ID 轻量游标分页参数（默认 limit=2000、上限 10000 保证单页 < 1MB）。 */
const listSelectableExcerptIdsPayloadSchema = z
  .object({
    limit: z.number().int().positive().max(10_000).optional(),
    cursor: vaultUnionKeySchema.nullable().optional(),
    sort: z.enum(['newest', 'oldest']).optional()
  })
  .optional()

/**
 * Vault 全局关键词检索（Omnibox 本机打分线路；打分后全集再切片）。
 * type 缺省 = 全部类型混排命中。
 */
const searchVaultItemsPayloadSchema = z.object({
  query: z.string().trim().min(1).max(200),
  type: SupportedMemoryItemTypeSchema.optional(),
  limit: z.number().int().positive().max(500).default(200),
  offset: z.number().int().nonnegative().default(0),
  /** head=按 offset 切片（默认）；tail=直达最后 limit 条。 */
  anchor: z.enum(['head', 'tail']).optional()
})

const getMemoryItemPayloadSchema = z.object({
  id: z.uuid()
})

const deleteMemoryItemPayloadSchema = z.object({
  id: z.uuid(),
  /**
   * 批删逐条软删时抑制 vaultRevision bump；批末由 BUMP_MEMORY_VAULT_REVISION 统一一次。
   * 单条删除勿传（默认 bump，路径不变）。
   */
  suppressVaultRevisionBump: z.boolean().optional()
})

const deleteMemoryItemsBatchPayloadSchema = z.object({
  ids: z.array(z.uuid()).min(1).max(2000),
  /** 批删分块期间抑制 vaultRevision bump；批末由 BUMP_MEMORY_VAULT_REVISION 统一一次。 */
  suppressVaultRevisionBump: z.boolean().optional(),
  /** 总批删条数提示（用于倒排大批量 markDirty 延后重建阈值判定）。 */
  totalCountHint: z.number().int().positive().max(100_000).optional()
})

/** 手动重试单张摘录媒体图（failed → pending → 踢队列）。 */
const retryExcerptMediaRefPayloadSchema = z.object({
  /** refs 表主键 ``ownerId\0memoryItemId\0refKey`` */
  refId: z.string().min(1)
})

const updateMemoryNotePayloadSchema = z.object({
  id: z.uuid(),
  /**
   * 非空 → 追加时间轴节点（兼容旧 UPDATE_MEMORY_NOTE）。
   * 空串不再表示清空整轴（须 DELETE_NOTE_ENTRY）。
   * wire 上限 5000（书签新写）；摘录仍由 application 强制 500。
   */
  note: z.string().trim().min(1).max(5000)
})

/** Detail：更新摘录（网页划重点 / 手动摘录）正式标题（写入 clues.title + titleSource=user；不动原文证据）。 */
const updateMemoryTitlePayloadSchema = z.object({
  id: z.uuid(),
  /** 非空标题；空串由 UI 拒绝，不落库。上限与手动录入一致（80）。 */
  title: z.string().trim().min(1).max(80)
})

/** 弹窗轻量命题标题：正文必填；可选来源字段（不用附注）。 */
const completeManualExcerptTitlePayloadSchema = z.object({
  text: z.string().trim().min(1).max(4000),
  url: z.string().max(2000).optional(),
  domain: z.string().max(253).optional(),
  sourceLabel: z.string().max(200).optional()
})

/** 按 MemoryItem 列出附注时间轴存活节点。 */
const listNoteEntriesPayloadSchema = z.object({
  memoryItemId: z.uuid()
})

/** 详情：追加时间轴节点。 */
const addNoteEntryPayloadSchema = z.object({
  memoryItemId: z.uuid(),
  body: z.string().trim().min(1).max(5000)
})

/** 详情：编辑单节点正文。 */
const updateNoteEntryPayloadSchema = z.object({
  memoryItemId: z.uuid(),
  noteEntryId: z.string().min(1),
  body: z.string().trim().min(1).max(5000)
})

/** 详情：删除单节点（写墓碑）。 */
const deleteNoteEntryPayloadSchema = z.object({
  memoryItemId: z.uuid(),
  noteEntryId: z.string().min(1)
})

const recordMemoryOpenPayloadSchema = z.object({
  id: z.uuid()
})

/** 全池否定一次提交；上限对齐排序池软顶 {@link RECALL_RESULT_POOL_LIMIT}。 */
const recordRecallDismissPayloadSchema = z.object({
  ids: z.array(z.uuid()).min(1).max(RECALL_RESULT_POOL_LIMIT)
})

/** §7.2：写入 settledCount（Mark / 经校准的 medium target），非裸 open。 */
const recordRecallSettlePayloadSchema = z.object({
  id: z.uuid()
})

/** 悬停浮层：按库内 URL 取本机预览（回传 data URL；IDB 仍存 ArrayBuffer）。 */
const getPagePreviewPayloadSchema = z.object({
  url: z.url()
})

/** 框选裁剪预览：按 memoryItemId 取本机 JPEG（回传 data URL）。 */
const getRegionPreviewPayloadSchema = z.object({
  memoryItemId: z.uuid()
})

/**
 * 框选确认层：保存前裁剪预览（只回传 dataUrl，不入库）。
 * 几何字段与 CAPTURE_TEXT_EXCERPT.regionCapture 一致；expectedUrl 为当前页 URL。
 */
const captureRegionPreviewPayloadSchema = z.object({
  rect: regionCaptureGeometrySchema.shape.rect,
  viewport: regionCaptureGeometrySchema.shape.viewport,
  devicePixelRatio: regionCaptureGeometrySchema.shape.devicePixelRatio,
  expectedUrl: z.string().min(1),
  ...capturePreviewTabContextSchema
})

/** 框选确认层预览裁剪失败原因（与 captureVisibleTabRegionJpeg 分类对齐）。 */
export const CaptureRegionPreviewFailureReasonSchema = z.enum([
  'uncapturable', // 期望 URL 不可截
  'gate_mismatch', // 活动 tab URL 与期望不符
  'capture_empty', // captureVisibleTab 未返回 data URL
  'resize_error' // createImageBitmap / OffscreenCanvas 链失败
])

export type CaptureRegionPreviewFailureReason = z.infer<
  typeof CaptureRegionPreviewFailureReasonSchema
>

/** Memory 操作面向 UI 的稳定错误码。 */
export const MemoryErrorCodeSchema = z.enum([
  'MEMORY_NOT_FOUND', // 条目不存在
  'MEMORY_OPERATION_FAILED', // 通用 Memory 操作失败
  'MEMORY_NOTE_TOO_LONG', // 附注超类型上限（书签 5000 / 摘录 500）
  'CAPTURE_UNSAVABLE_PAGE', // 当前页不可存
  'CAPTURE_EMPTY_SELECTION', // 无有效选区
  'BOOKMARK_SYNC_DISABLED', // 书签同步未开（ADR-031）
  'DETAIL_EXPORT_INVALID_COUNT', // detail export 至少 1 条
  'DETAIL_EXPORT_ITEM_NOT_FOUND', // 所选条目不存在或已删
  'DETAIL_EXPORT_OPERATION_FAILED', // detail export 导出失败
  'PAGE_PREVIEW_NOT_FOUND', // 无本机预览截图（走骨架 fallback）
  'EXCERPT_MEDIA_REF_NOT_FOUND', // 媒体 ref 不存在
  'EXCERPT_MEDIA_REF_NOT_RETRYABLE', // 非 failed / 非 http 手动保存，不可重试
  'EXCERPT_MEDIA_REPAIR_BUSY' // 存量一键修复作业进行中，拒绝重复入队
])

export type MemoryErrorCode = z.infer<typeof MemoryErrorCodeSchema>

/** 捕获 Text Excerpt MemoryItem。 */
export type CaptureTextExcerptMessage = {
  scope: BackgroundMessageScope
  type: 'CAPTURE_TEXT_EXCERPT'
  payload: z.infer<typeof captureTextExcerptPayloadSchema>
}

/** Vault 手动录入 Text Excerpt。 */
export type CaptureManualTextExcerptMessage = {
  scope: BackgroundMessageScope
  type: 'CAPTURE_MANUAL_TEXT_EXCERPT'
  payload: z.infer<typeof captureManualTextExcerptPayloadSchema>
}

/** 手动重试单张摘录媒体图。 */
export type RetryExcerptMediaRefMessage = {
  scope: BackgroundMessageScope
  type: 'RETRY_EXCERPT_MEDIA_REF'
  payload: z.infer<typeof retryExcerptMediaRefPayloadSchema>
}

/** 存量摘录媒体盘点（只读、无网络）。 */
export type GetExcerptMediaRepairInventoryMessage = {
  scope: BackgroundMessageScope
  type: 'GET_EXCERPT_MEDIA_REPAIR_INVENTORY'
  payload?: { forceRefresh?: boolean }
}

/** 启动存量摘录媒体一键修复。 */
export type StartExcerptMediaRepairMessage = {
  scope: BackgroundMessageScope
  type: 'START_EXCERPT_MEDIA_REPAIR'
}

/** 查询一键修复进度。 */
export type GetExcerptMediaRepairProgressMessage = {
  scope: BackgroundMessageScope
  type: 'GET_EXCERPT_MEDIA_REPAIR_PROGRESS'
}

/** 取消一键修复（删未开始 pending）。 */
export type CancelExcerptMediaRepairMessage = {
  scope: BackgroundMessageScope
  type: 'CANCEL_EXCERPT_MEDIA_REPAIR'
}

/** 本机媒体用量（blob meta）。 */
export type GetMemoryMediaUsageMessage = {
  scope: BackgroundMessageScope
  type: 'GET_MEMORY_MEDIA_USAGE'
}

/** 踢云字节下拉队列（详情打开摘录优先）。 */
export type KickMediaByteDownloadMessage = {
  scope: BackgroundMessageScope
  type: 'KICK_MEDIA_BYTE_DOWNLOAD'
  payload?: { memoryItemId?: string }
}

/** 清理可重建 page preview 缓存。 */
export type ClearPagePreviewCacheMessage = {
  scope: BackgroundMessageScope
  type: 'CLEAR_PAGE_PREVIEW_CACHE'
}

/** 列出当前用户的 MemoryItem（UI 出口剥 embedding 三字段）。 */
export type ListMemoryItemsMessage = {
  scope: BackgroundMessageScope
  type: 'LIST_MEMORY_ITEMS'
  payload?: z.infer<typeof listMemoryItemsPayloadSchema>
}

/** 全部 tab 两路游标归并分页（全序 (savedAt DESC, id DESC)；UI 出口剥 embedding）。 */
export type ListVaultUnionPageMessage = {
  scope: BackgroundMessageScope
  type: 'LIST_VAULT_UNION_PAGE'
  payload?: z.infer<typeof listVaultUnionPagePayloadSchema>
}

/** 全部/摘录 tab 批量全选：轻量游标分页返回活跃摘录 ID 列表。 */
export type ListSelectableExcerptIdsMessage = {
  scope: BackgroundMessageScope
  type: 'LIST_SELECTABLE_EXCERPT_IDS'
  payload?: z.infer<typeof listSelectableExcerptIdsPayloadSchema>
}

/** Vault 全局关键词检索（Omnibox 本机离线打分；返回分页切片 + 全集 total；UI 出口剥 embedding）。 */
export type SearchVaultItemsMessage = {
  scope: BackgroundMessageScope
  type: 'SEARCH_VAULT_ITEMS'
  payload: z.infer<typeof searchVaultItemsPayloadSchema>
}

/**
 * Vault / Detail「已提炼」徽标轻量索引。
 * 仅 id + sourceUrl；无正文 / embedding。
 */
export type ListAutoExtractIndexMessage = {
  scope: BackgroundMessageScope
  type: 'LIST_AUTO_EXTRACT_INDEX'
}

/** 按 id 读取单条 MemoryItem。 */
export type GetMemoryItemMessage = {
  scope: BackgroundMessageScope
  type: 'GET_MEMORY_ITEM'
  payload: z.infer<typeof getMemoryItemPayloadSchema>
}

/** 软删 MemoryItem（摘录 / 书签；书签仅删 Yiveno 记忆）。 */
export type DeleteMemoryItemMessage = {
  scope: BackgroundMessageScope
  type: 'DELETE_MEMORY_ITEM'
  payload: z.infer<typeof deleteMemoryItemPayloadSchema>
}

/** 批量软删 MemoryItem（分块单事务 + 倒排阈值延后重建；书签先批量墓碑再软删）。 */
export type DeleteMemoryItemsBatchMessage = {
  scope: BackgroundMessageScope
  type: 'DELETE_MEMORY_ITEMS_BATCH'
  payload: z.infer<typeof deleteMemoryItemsBatchPayloadSchema>
}

/** 批删收尾：统一 bump 一次 vaultRevision（触发盘点/面板刷新）。 */
export type BumpMemoryVaultRevisionMessage = {
  scope: BackgroundMessageScope
  type: 'BUMP_MEMORY_VAULT_REVISION'
}

/** 更新 MemoryItem 的 clues.note（兼容：非空追加时间轴节点）。 */
export type UpdateMemoryNoteMessage = {
  scope: BackgroundMessageScope
  type: 'UPDATE_MEMORY_NOTE'
  payload: z.infer<typeof updateMemoryNotePayloadSchema>
}

/** 更新摘录（网页划重点 / 手动摘录）clues.title（锁定 titleSource=user；更新 updatedAt）。 */
export type UpdateMemoryTitleMessage = {
  scope: BackgroundMessageScope
  type: 'UPDATE_MEMORY_TITLE'
  payload: z.infer<typeof updateMemoryTitlePayloadSchema>
}

/** 手动摘录弹窗：请求轻量命题标题（Worker /api/ai/enrichment/title）。 */
export type CompleteManualExcerptTitleMessage = {
  scope: BackgroundMessageScope
  type: 'COMPLETE_MANUAL_EXCERPT_TITLE'
  payload: z.infer<typeof completeManualExcerptTitlePayloadSchema>
}

/** 列出条目附注时间轴存活节点。 */
export type ListNoteEntriesMessage = {
  scope: BackgroundMessageScope
  type: 'LIST_NOTE_ENTRIES'
  payload: z.infer<typeof listNoteEntriesPayloadSchema>
}

/** 追加附注时间轴节点。 */
export type AddNoteEntryMessage = {
  scope: BackgroundMessageScope
  type: 'ADD_NOTE_ENTRY'
  payload: z.infer<typeof addNoteEntryPayloadSchema>
}

/** 编辑附注时间轴节点正文。 */
export type UpdateNoteEntryMessage = {
  scope: BackgroundMessageScope
  type: 'UPDATE_NOTE_ENTRY'
  payload: z.infer<typeof updateNoteEntryPayloadSchema>
}

/** 删除附注时间轴节点（墓碑）。 */
export type DeleteNoteEntryMessage = {
  scope: BackgroundMessageScope
  type: 'DELETE_NOTE_ENTRY'
  payload: z.infer<typeof deleteNoteEntryPayloadSchema>
}

/** 记录用户打开某条 Memory（写 openCount / lastOpenedAt）。 */
export type RecordMemoryOpenMessage = {
  scope: BackgroundMessageScope
  type: 'RECORD_MEMORY_OPEN'
  payload: z.infer<typeof recordMemoryOpenPayloadSchema>
}

/** 记录否定反馈（Need A Clue / 结果「都不是这些」）。 */
export type RecordRecallDismissMessage = {
  scope: BackgroundMessageScope
  type: 'RECORD_RECALL_DISMISS'
  payload: z.infer<typeof recordRecallDismissPayloadSchema>
}

/** 记录 Recall settled 正例（§7.2 settledCount）。 */
export type RecordRecallSettleMessage = {
  scope: BackgroundMessageScope
  type: 'RECORD_RECALL_SETTLE'
  payload: z.infer<typeof recordRecallSettlePayloadSchema>
}

/** 多选导出 detail export（§5.10.4；≥1 条；可传 ids 或 all-matching selection）。 */
export type ExportDetailExportMessage = {
  scope: BackgroundMessageScope
  type: 'EXPORT_DETAIL_EXPORT'
  payload: z.infer<typeof exportDetailExportPayloadSchema>
}

/** 金库批量 all-matching：按描述符+排除+水位计数。 */
export type CountVaultBatchSelectionMessage = {
  scope: BackgroundMessageScope
  type: 'COUNT_VAULT_BATCH_SELECTION'
  payload: z.infer<typeof countVaultBatchSelectionPayloadSchema>
}

/** 金库批量 all-matching：扫一页匹配 id 并 softDeleteMany。 */
export type DeleteVaultBatchSelectionChunkMessage = {
  scope: BackgroundMessageScope
  type: 'DELETE_VAULT_BATCH_SELECTION_CHUNK'
  payload: z.infer<typeof deleteVaultBatchSelectionChunkPayloadSchema>
}

/** 读取本机页面预览截图（悬停浮层；无则 PAGE_PREVIEW_NOT_FOUND）。 */
export type GetPagePreviewMessage = {
  scope: BackgroundMessageScope
  type: 'GET_PAGE_PREVIEW'
  payload: z.infer<typeof getPagePreviewPayloadSchema>
}

/** 读取本机框选裁剪预览（无则 PAGE_PREVIEW_NOT_FOUND）。 */
export type GetRegionPreviewMessage = {
  scope: BackgroundMessageScope
  type: 'GET_REGION_PREVIEW'
  payload: z.infer<typeof getRegionPreviewPayloadSchema>
}

/** 框选确认层：保存前裁剪预览（只回传，不入库）。 */
export type CaptureRegionPreviewMessage = {
  scope: BackgroundMessageScope
  type: 'CAPTURE_REGION_PREVIEW'
  payload: z.infer<typeof captureRegionPreviewPayloadSchema>
}

/** 划词保存后回响：SW 内查库 + 解析（content 不拖 core/recall 重依赖）。 */
export type ResolveCaptureEchoMessage = {
  scope: BackgroundMessageScope
  type: 'RESOLVE_CAPTURE_ECHO'
  payload: {
    selectedText: string
    excludeItemId?: string
    locale?: string
  }
}

/** content 在 DOM 展示回响后上报 shown（未展示不计）。 */
export type CaptureEchoShownMessage = {
  scope: BackgroundMessageScope
  type: 'CAPTURE_ECHO_SHOWN'
  payload: {
    memoryItemId: string
    tier: 0 | 1 | 2
  }
}

/** 回响「展开参考」点击埋点（与 shown 会话配对）。 */
export type CaptureEchoOpenClickedMessage = {
  scope: BackgroundMessageScope
  type: 'CAPTURE_ECHO_OPEN_CLICKED'
  payload: {
    taskId: string
    traceId: string
    memoryItemId: string
  }
}

/** 划词工具条「用这段来找」点击埋点（仅 source，不含选区/clue）。 */
export type SelectionFindClickedMessage = {
  scope: BackgroundMessageScope
  type: 'SELECTION_FIND_CLICKED'
  payload: {
    /** 普通划词 / 框选确认层 */
    source: 'selection' | 'region_confirm'
  }
}

export type MemoryBackgroundMessage =
  | CaptureTextExcerptMessage
  | CaptureManualTextExcerptMessage
  | RetryExcerptMediaRefMessage
  | GetExcerptMediaRepairInventoryMessage
  | StartExcerptMediaRepairMessage
  | GetExcerptMediaRepairProgressMessage
  | CancelExcerptMediaRepairMessage
  | GetMemoryMediaUsageMessage
  | KickMediaByteDownloadMessage
  | ClearPagePreviewCacheMessage
  | CaptureRegionPreviewMessage
  | ResolveCaptureEchoMessage
  | CaptureEchoShownMessage
  | CaptureEchoOpenClickedMessage
  | SelectionFindClickedMessage
  | ListMemoryItemsMessage
  | ListVaultUnionPageMessage
  | ListSelectableExcerptIdsMessage
  | SearchVaultItemsMessage
  | ListAutoExtractIndexMessage
  | GetMemoryItemMessage
  | DeleteMemoryItemMessage
  | DeleteMemoryItemsBatchMessage
  | DeleteVaultBatchSelectionChunkMessage
  | CountVaultBatchSelectionMessage
  | BumpMemoryVaultRevisionMessage
  | UpdateMemoryNoteMessage
  | UpdateMemoryTitleMessage
  | CompleteManualExcerptTitleMessage
  | ListNoteEntriesMessage
  | AddNoteEntryMessage
  | UpdateNoteEntryMessage
  | DeleteNoteEntryMessage
  | RecordMemoryOpenMessage
  | RecordRecallDismissMessage
  | RecordRecallSettleMessage
  | ExportDetailExportMessage
  | GetPagePreviewMessage
  | GetRegionPreviewMessage

export type MemoryItemSuccessResponse = {
  ok: true
  item: MemoryItem
  /** 摘录保存去重命中已存未删条目时为 true（可选，后向兼容） */
  duplicate?: boolean
  /** 框选裁剪 JPEG data URL（有 regionCapture 时尽力返回；duplicate 也返回但不落 store） */
  regionPreviewDataUrl?: string
}

/** 时间轴列表成功响应（字段名 noteEntries，避免与 LIST_AUTO_EXTRACT_INDEX.entries 并集歧义）。 */
export type ListNoteEntriesSuccessResponse = {
  ok: true
  noteEntries: NoteEntry[]
}

export type MemoryItemListSuccessResponse = {
  ok: true
  items: MemoryItem[]
  total: number
  /** 摘录条目最新存活批注原话 + 总数（可选，后向兼容）。 */
  noteSummaries?: Record<string, MemoryItemNoteSummary>
  /** 尾页/向上续载游标（anchor='tail' 或 beforeCursor 查询返回）。 */
  prevCursor?: { updatedAt: string; id: string } | null
  /** 当前窗口之前是否仍有条目。 */
  hasPrev?: boolean
  /** 当前返回窗口在全集中的起始下标（搜索尾页直达返回）。 */
  windowStartIndex?: number
}

/** auto_extract 徽标索引最小条目（无正文 / embedding）。 */
export type AutoExtractIndexListEntry = {
  id: string
  sourceUrl: string
}

export type ListAutoExtractIndexSuccessResponse = {
  ok: true
  entries: AutoExtractIndexListEntry[]
}

export type MemoryDismissSuccessResponse = {
  ok: true
  updated: number
}

export type MemoryEmbeddingBackfillSuccessResponse = {
  ok: true
  /** 已成功写回 embedding 的条数（Settings 文案沿用 enqueued 字段名） */
  enqueued: number
  scanned: number
  /** 失败条数（含配额中断） */
  failed?: number
  /** IndexedDB 配额耗尽导致中断 */
  quotaHit?: boolean
}

export type ExportDetailExportSuccessResponse = {
  ok: true
  pack: DetailExport
  /** 下载用 Markdown（相对路径或去签外部地址 + 明示） */
  markdown: string
  /** 剪贴板用 Markdown（图片位不含外部地址假装完整） */
  clipboardMarkdown: string
  /** 有 ready 本机图时的 zip（base64）；无则省略 */
  zipBase64?: string
  /** 建议下载文件名（含扩展名） */
  downloadFileName: string
  /** zip 内成功写入的图片数 */
  imageCount: number
  /** 正文侧缺失本机图次数 */
  missingImageCount: number
}

/**
 * 本机预览 JPEG。
 * data URL（base64）：扩展消息通道 JSON 序列化，Blob/ArrayBuffer 到不了面板。
 */
export type PagePreviewSuccessResponse = {
  ok: true
  dataUrl: string
  width: number
  height: number
}

/** 框选确认层预览裁剪成功（仅 dataUrl；不入库）。 */
export type CaptureRegionPreviewSuccessResponse = {
  ok: true
  dataUrl: string
}

/** 框选确认层预览裁剪失败（reason 沿用 crop 失败分类；不挡确认层）。 */
export type CaptureRegionPreviewFailureResponse = {
  ok: false
  reason: CaptureRegionPreviewFailureReason
}

/**
 * 框选确认层预览响应（独立于 MemoryBackgroundResponse）。
 * 失败用 reason 而非 errorCode，避免污染 Memory 错误收窄。
 */
export type CaptureRegionPreviewResponse =
  CaptureRegionPreviewSuccessResponse | CaptureRegionPreviewFailureResponse

export type MemoryItemErrorResponse = {
  ok: false
  errorCode: MemoryErrorCode
  /** 调试用；UI 不得用于控制流或主文案。 */
  error?: string
}

/** 保存时回响解析成功（echo 为 null = 无命中，非错误）。shown 埋点由 CAPTURE_ECHO_SHOWN 另报。 */
export type ResolveCaptureEchoSuccessResponse = {
  ok: true
  echo: CaptureEchoUiPresentation | null
}

export type CaptureEchoShownResponse = {
  ok: true
  telemetrySession: {
    taskId: string
    traceId: string
    memoryItemId: string
  }
}

export type CaptureEchoOpenClickedResponse = {
  ok: true
}

export type SelectionFindClickedResponse = {
  ok: true
}

export type RetryExcerptMediaRefSuccessResponse = {
  ok: true
  requeued: true
}

export type GetExcerptMediaRepairInventorySuccessResponse = {
  ok: true
  excerptCount: number
  imageCount: number
  fromCache: boolean
  vaultRevision: number
  /** 云端媒体拉回未排空时为 true（抑制手动存本机提示） */
  cloudMediaPullInFlight: boolean
  sourceFetchQueueRemaining: number
  dueSourceFetchCount: number
  sourceMediaFetchInFlight: boolean
}

export type StartExcerptMediaRepairSuccessResponse = {
  ok: true
  started: boolean
  reason?: 'already_running' | 'nothing_to_repair'
  jobId: string | null
  enqueuedCount: number
  excerptCount: number
  imageCount: number
}

export type ExcerptMediaRepairFailureBucketDto = {
  failureCode: string
  count: number
}

export type GetExcerptMediaRepairProgressSuccessResponse = {
  ok: true
  jobId: string | null
  status: 'idle' | 'running' | 'cancelled' | 'completed'
  total: number
  completed: number
  failed: number
  remaining: number
  failureBuckets: ExcerptMediaRepairFailureBucketDto[]
  goneCount: number
  authRequiredCount: number
}

export type CancelExcerptMediaRepairSuccessResponse = {
  ok: true
  cancelled: boolean
  deletedPending: number
}

export type GetMemoryMediaUsageSuccessResponse = {
  ok: true
  totalBytes: number
  blobCount: number
  softQuotaBytes: number
  softQuotaWarnedAt: string | null
  overSoftQuota: boolean
}

export type ClearPagePreviewCacheSuccessResponse = {
  ok: true
  cleared: number
}

/** 批量软删成功响应（含每条归类，供 UI 进度更新与失败项重试）。 */
export type DeleteMemoryItemsBatchSuccessResponse = {
  ok: true
  deletedIds: string[]
  notFoundIds: string[]
  failedIds: string[]
}

/** all-matching 选中计数。 */
export type CountVaultBatchSelectionSuccessResponse = {
  ok: true
  count: number
  excerpts: number
  bookmarks: number
}

/** all-matching 分块删除一页。 */
export type DeleteVaultBatchSelectionChunkSuccessResponse = {
  ok: true
  deletedIds: string[]
  notFoundIds: string[]
  failedIds: string[]
  browseCursor: VaultUnionKey | null
  searchOffset: number | null
  hasMore: boolean
  /** 本分块扫到的匹配 id 数（含删失败）。 */
  scannedCount: number
}

/** 批删收尾 bump vaultRevision。 */
export type BumpMemoryVaultRevisionSuccessResponse = {
  ok: true
  revision: number
}

/** 手动摘录弹窗轻量命题标题成功。 */
export type CompleteManualExcerptTitleSuccessResponse = {
  ok: true
  title: string
}

/** 全部 tab 两路游标归并分页响应。 */
export type ListVaultUnionPageSuccessResponse = {
  ok: true
  items: MemoryItem[]
  nextCursor: VaultUnionCursor | null
  hasMore: boolean
  /** 向上续载游标（direction='backward' 返回）。 */
  prevCursor?: VaultUnionCursor | null
  /** 当前窗口之前是否仍有条目（direction='backward' 返回）。 */
  hasPrev?: boolean
  /** 并集总数 = 活跃 Memory 数 + 互斥未入库书签数 */
  total: number
  /** 活跃摘录总数（供批量全选计数展示） */
  selectableExcerptCount: number
  bookmarkStructureHash: string
  memoryUrlRevision: number
  /** 本页摘录条目最新存活批注原话 + 总数（可选，后向兼容）。 */
  noteSummaries?: Record<string, MemoryItemNoteSummary>
}

/** 活跃摘录 ID 轻量分页响应。 */
export type ListSelectableExcerptIdsSuccessResponse = {
  ok: true
  ids: string[]
  nextCursor: VaultUnionKey | null
  hasMore: boolean
  selectableExcerptCount: number
  total: number
}

export type MemoryBackgroundResponse =
  | MemoryItemSuccessResponse
  | MemoryItemListSuccessResponse
  | ListVaultUnionPageSuccessResponse
  | ListSelectableExcerptIdsSuccessResponse
  | ListNoteEntriesSuccessResponse
  | ListAutoExtractIndexSuccessResponse
  | MemoryDismissSuccessResponse
  | MemoryEmbeddingBackfillSuccessResponse
  | ExportDetailExportSuccessResponse
  | PagePreviewSuccessResponse
  | ResolveCaptureEchoSuccessResponse
  | CaptureEchoShownResponse
  | CaptureEchoOpenClickedResponse
  | SelectionFindClickedResponse
  | RetryExcerptMediaRefSuccessResponse
  | GetExcerptMediaRepairInventorySuccessResponse
  | StartExcerptMediaRepairSuccessResponse
  | GetExcerptMediaRepairProgressSuccessResponse
  | CancelExcerptMediaRepairSuccessResponse
  | GetMemoryMediaUsageSuccessResponse
  | ClearPagePreviewCacheSuccessResponse
  | DeleteMemoryItemsBatchSuccessResponse
  | DeleteVaultBatchSelectionChunkSuccessResponse
  | CountVaultBatchSelectionSuccessResponse
  | BumpMemoryVaultRevisionSuccessResponse
  | CompleteManualExcerptTitleSuccessResponse
  | MemoryItemErrorResponse

export function parseCaptureTextExcerptPayload(value: unknown) {
  return captureTextExcerptPayloadSchema.parse(value)
}

export function parseCaptureManualTextExcerptPayload(value: unknown) {
  return captureManualTextExcerptPayloadSchema.parse(value)
}

export function parseRetryExcerptMediaRefPayload(value: unknown) {
  return retryExcerptMediaRefPayloadSchema.parse(value)
}

const getExcerptMediaRepairInventoryPayloadSchema = z
  .object({
    forceRefresh: z.boolean().optional()
  })
  .optional()

export function parseGetExcerptMediaRepairInventoryPayload(value: unknown) {
  return getExcerptMediaRepairInventoryPayloadSchema.parse(value) ?? {}
}

export function parseListMemoryItemsPayload(value: unknown) {
  return listMemoryItemsPayloadSchema.parse(value)
}

export function parseListVaultUnionPagePayload(value: unknown) {
  return listVaultUnionPagePayloadSchema.parse(value)
}

export function parseListSelectableExcerptIdsPayload(value: unknown) {
  return listSelectableExcerptIdsPayloadSchema.parse(value)
}

export function parseSearchVaultItemsPayload(value: unknown) {
  return searchVaultItemsPayloadSchema.parse(value)
}

export function parseGetMemoryItemPayload(value: unknown) {
  return getMemoryItemPayloadSchema.parse(value)
}

export function parseDeleteMemoryItemPayload(value: unknown) {
  return deleteMemoryItemPayloadSchema.parse(value)
}

export function parseDeleteMemoryItemsBatchPayload(value: unknown) {
  return deleteMemoryItemsBatchPayloadSchema.parse(value)
}

export function parseUpdateMemoryNotePayload(value: unknown) {
  return updateMemoryNotePayloadSchema.parse(value)
}

export function parseUpdateMemoryTitlePayload(value: unknown) {
  return updateMemoryTitlePayloadSchema.parse(value)
}

export function parseCompleteManualExcerptTitlePayload(value: unknown) {
  return completeManualExcerptTitlePayloadSchema.parse(value)
}

export function parseListNoteEntriesPayload(value: unknown) {
  return listNoteEntriesPayloadSchema.parse(value)
}

export function parseAddNoteEntryPayload(value: unknown) {
  return addNoteEntryPayloadSchema.parse(value)
}

export function parseUpdateNoteEntryPayload(value: unknown) {
  return updateNoteEntryPayloadSchema.parse(value)
}

export function parseDeleteNoteEntryPayload(value: unknown) {
  return deleteNoteEntryPayloadSchema.parse(value)
}

export function parseRecordMemoryOpenPayload(value: unknown) {
  return recordMemoryOpenPayloadSchema.parse(value)
}

export function parseRecordRecallDismissPayload(value: unknown) {
  return recordRecallDismissPayloadSchema.parse(value)
}

export function parseRecordRecallSettlePayload(value: unknown) {
  return recordRecallSettlePayloadSchema.parse(value)
}

export function parseExportDetailExportPayload(value: unknown) {
  return exportDetailExportPayloadSchema.parse(value)
}

export function parseCountVaultBatchSelectionPayload(value: unknown) {
  return countVaultBatchSelectionPayloadSchema.parse(value)
}

export function parseDeleteVaultBatchSelectionChunkPayload(value: unknown) {
  return deleteVaultBatchSelectionChunkPayloadSchema.parse(value)
}

export function parseGetPagePreviewPayload(value: unknown) {
  return getPagePreviewPayloadSchema.parse(value)
}

export function parseGetRegionPreviewPayload(value: unknown) {
  return getRegionPreviewPayloadSchema.parse(value)
}

export function parseCaptureRegionPreviewPayload(value: unknown) {
  return captureRegionPreviewPayloadSchema.parse(value)
}

const resolveCaptureEchoPayloadSchema = z.object({
  selectedText: z.string().trim().min(1).max(CAPTURE_ECHO_SELECTED_TEXT_MAX),
  excludeItemId: z.string().uuid().optional(),
  locale: z.string().min(2).max(32).optional()
})

const captureEchoShownPayloadSchema = z.object({
  memoryItemId: z.string().uuid(),
  tier: z.union([z.literal(0), z.literal(1), z.literal(2)])
})

const captureEchoOpenClickedPayloadSchema = z.object({
  taskId: z.string().uuid(),
  traceId: z.string().uuid(),
  memoryItemId: z.string().uuid()
})

const selectionFindClickedPayloadSchema = z.object({
  source: z.enum([
    'selection', // 普通划词工具条
    'region_confirm' // 框选确认层
  ])
})

export function parseResolveCaptureEchoPayload(value: unknown) {
  return resolveCaptureEchoPayloadSchema.parse(value)
}

export function parseCaptureEchoShownPayload(value: unknown) {
  return captureEchoShownPayloadSchema.parse(value)
}

export function parseCaptureEchoOpenClickedPayload(value: unknown) {
  return captureEchoOpenClickedPayloadSchema.parse(value)
}

export function parseSelectionFindClickedPayload(value: unknown) {
  return selectionFindClickedPayloadSchema.parse(value)
}

/** KICK_MEDIA_BYTE_DOWNLOAD 可选 payload */
export const KickMediaByteDownloadPayloadSchema = z
  .object({
    memoryItemId: z.uuid().optional()
  })
  .optional()

export function parseKickMediaByteDownloadPayload(
  value: unknown
): z.infer<typeof KickMediaByteDownloadPayloadSchema> {
  return KickMediaByteDownloadPayloadSchema.parse(value)
}
