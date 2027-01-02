/**
 * Cloud MemoryItem Zod（与 extension MemoryItemSchema 同构）。
 * 同步 API 入站校验；禁止跨用户伪造 ownerId。
 */

import { z } from 'zod'

const CaptureEntrySchema = z.enum([
  'popup', // 遗留 capture 入口（原 Action Popup 时代）
  'context_menu', // 右键菜单
  'selection_toolbar', // 划词浮层
  'omnibox', // 地址栏
  'shortcut', // 快捷键
  'sync', // Chrome 书签同步
  'import', // 书签导入
  'getting_started', // 安装引导演示页
  'region_capture', // 框选保存
  'manual' // Vault 手动录入
])

const TextExcerptOriginSchema = z.enum([
  'user', // 用户主动摘录
  'auto_extract' // 打开库内页后自动提炼
])

/** 手动摘录标题来源（与 extension MemoryTitleSourceSchema 对齐）。 */
const MemoryTitleSourceSchema = z.enum([
  'derived', // 正文首行派生
  'llm', // enrichment 命题标题
  'user' // 用户编辑锁定
])

const MemoryCluesSchema = z.object({
  title: z.string().optional(),
  /** 标题来源（手动摘录）；缺省仅手动摘录按 derived 理解 */
  titleSource: MemoryTitleSourceSchema.optional(),
  textExcerpt: z.string().optional(),
  summary: z.string().optional(),
  keywords: z.array(z.string()).default([]),
  entities: z.array(z.string()).default([]),
  embedding: z.array(z.number()).optional(),
  embeddingModel: z.string().optional(),
  embeddingDim: z.number().int().positive().optional(),
  sourceUrl: z.url().optional(),
  domain: z.string().optional(),
  captureEntry: CaptureEntrySchema.optional(),
  openCount: z.number().int().nonnegative().default(0),
  lastOpenedAt: z.iso.datetime().nullable().optional(),
  /** §7.2 settled 正例次数；often_opened 只读此字段 */
  settledCount: z.number().int().nonnegative().default(0),
  lastSettledAt: z.iso.datetime().nullable().optional(),
  dismissCount: z.number().int().nonnegative().default(0),
  lastDismissedAt: z.iso.datetime().nullable().optional(),
  tags: z.array(z.string()).default([]),
  note: z.string().optional()
})

const BookmarkPayloadSchema = z.object({
  title: z.string().min(1),
  url: z.url(),
  domain: z.string().min(1),
  faviconUrl: z.url().optional(),
  chromeBookmarkId: z.string().optional(),
  parentFolderId: z.string().optional(),
  chromeCreatedAt: z.iso.datetime().optional()
})

/** 网页划重点原位锚点（与 extension HighlightAnchorSchema 同构；严禁含 textFragment）。 */
const HighlightAnchorSchema = z.object({
  normVersion: z.number().int().positive(),
  quote: z.object({
    exact: z.string().min(1).max(10_000),
    prefix: z.string().max(64),
    suffix: z.string().max(64)
  }),
  position: z
    .object({
      start: z.number().int().nonnegative(),
      end: z.number().int().nonnegative()
    })
    .refine(pos => pos.end >= pos.start, { message: 'position.end must be >= position.start' }),
  xpath: z.object({
    startContainer: z.string().min(1).max(2048),
    startOffset: z.number().int().nonnegative(),
    endContainer: z.string().min(1).max(2048),
    endOffset: z.number().int().nonnegative()
  })
})

const TextExcerptPayloadSchema = z.object({
  selectedText: z.string().min(1),
  sourceUrl: z.url().optional(),
  pageTitle: z.string(),
  domain: z.string().min(1).optional(),
  contextBefore: z.string().optional(),
  contextAfter: z.string().optional(),
  anchor: HighlightAnchorSchema.optional(),
  sourceLabel: z.string().min(1).optional(),
  origin: TextExcerptOriginSchema.optional()
})

const memoryItemBaseSchema = z.object({
  id: z.uuid(),
  ownerId: z.uuid(),
  sourceLocalProfileId: z.uuid(),
  clues: MemoryCluesSchema,
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  deletedAt: z.iso.datetime().nullable().optional()
})

export const BookmarkMemoryItemSchema = memoryItemBaseSchema.extend({
  type: z.literal('bookmark'),
  payload: BookmarkPayloadSchema
})

export const TextExcerptMemoryItemSchema = memoryItemBaseSchema.extend({
  type: z.literal('text_excerpt'),
  payload: TextExcerptPayloadSchema
})

export const MemoryItemSchema = z.discriminatedUnion('type', [
  BookmarkMemoryItemSchema,
  TextExcerptMemoryItemSchema
])

export type MemoryItem = z.infer<typeof MemoryItemSchema>

/** 同步批量上限（与扩展 bulk import 对齐；单次 HTTP body 上限，≠ PostgREST `.in` 批）。 */
export const MEMORY_SYNC_BATCH_MAX = 2000 as const

/**
 * PostgREST `.in(...)` / upsert 安全批大小。
 * 超过此数拼进 URL 易触 Warp/PostgREST header 上限（连接关闭 → memory_upsert_failed）。
 * id 查询与 upsert 均须按此切开；扩展 HTTP push 切片亦对齐。
 */
export const MEMORY_SYNC_IN_FILTER_BATCH_SIZE = 200 as const

/**
 * 单页拉取条数：与本地 `supabase/config.toml` `max_rows` 对齐。
 * PostgREST 单响应硬顶；客户端必须按 (updated_at,id) 游标分页拉全。
 */
export const MEMORY_SYNC_PAGE_SIZE = 1000 as const

/**
 * 单次 HTTP pull 响应条数安全阀（数值与 PAGE_SIZE 同为 1000；独立导出避免 knip duplicate）。
 * 总量由客户端游标拉全，不再按全库条数拒绝。
 * 历史曾作全量压力点边界（20000 → `memory_pull_limit_exceeded`），该语义已退役。
 */
export const MEMORY_SYNC_PULL_MAX = 1000 as const

/**
 * `POST /replace` 入站单次 body 上限（与历史压力档对齐；≠ pull 分页）。
 */
export const MEMORY_SYNC_REPLACE_MAX = 20000 as const

/** pull 游标：按 (updated_at ASC, id ASC) 排他下界。 */
export const MemoryPullCursorSchema = z.object({
  updatedAt: z.string().datetime(),
  id: z.string().uuid()
})

export type MemoryPullCursor = z.infer<typeof MemoryPullCursorSchema>
