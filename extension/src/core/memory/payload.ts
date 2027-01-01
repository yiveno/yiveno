import { z } from 'zod'

import {
  HIGHLIGHT_ANCHOR_CONTEXT_MAX_CHARS,
  HIGHLIGHT_ANCHOR_EXACT_MAX_CHARS,
  HIGHLIGHT_ANCHOR_XPATH_MAX_LENGTH
} from '@/core/capture/highlight-anchor'

/**
 * 网页划重点原位锚点 Zod Schema（v1）。
 * 严禁包含 `textFragment`；`prefix`/`suffix` 硬封顶 64 字符。
 * 存量数据无 `anchor` 合法存在，读取侧容忍缺失。
 */
export const HighlightAnchorSchema = z.object({
  /** 文本规范化版本号（当前固定为 1） */
  normVersion: z.number().int().positive(),
  /** W3C TextQuoteSelector（exact + prefix/suffix ≤ 64 字符） */
  quote: z.object({
    exact: z.string().min(1).max(HIGHLIGHT_ANCHOR_EXACT_MAX_CHARS),
    prefix: z.string().max(HIGHLIGHT_ANCHOR_CONTEXT_MAX_CHARS),
    suffix: z.string().max(HIGHLIGHT_ANCHOR_CONTEXT_MAX_CHARS)
  }),
  /** W3C TextPositionSelector（全页规范化文本字符偏移） */
  position: z
    .object({
      start: z.number().int().nonnegative(),
      end: z.number().int().nonnegative()
    })
    .refine(pos => pos.end >= pos.start, { message: 'position.end must be >= position.start' }),
  /** DOM XPath 对（起止节点路径 + Range 偏移） */
  xpath: z.object({
    startContainer: z.string().min(1).max(HIGHLIGHT_ANCHOR_XPATH_MAX_LENGTH),
    startOffset: z.number().int().nonnegative(),
    endContainer: z.string().min(1).max(HIGHLIGHT_ANCHOR_XPATH_MAX_LENGTH),
    endOffset: z.number().int().nonnegative()
  })
})

/** Bookmark MemoryItem 载荷。 */
export const BookmarkPayloadSchema = z.object({
  /** 书签标题 */
  title: z.string().min(1),
  /** 书签 URL */
  url: z.url(),
  /** 域名（无路径） */
  domain: z.string().min(1),
  /** favicon URL（可选） */
  faviconUrl: z.url().optional(),
  /** Chrome 书签节点 id（本机灌库） */
  chromeBookmarkId: z.string().optional(),
  /** Chrome 父文件夹 id */
  parentFolderId: z.string().optional(),
  /** Chrome 书签创建时间（ISO） */
  chromeCreatedAt: z.iso.datetime().optional()
})

export type BookmarkPayload = z.infer<typeof BookmarkPayloadSchema>

/** 摘录来源：缺省 / user = 用户划词；auto_extract = 打开页自动提炼摘要。 */
export const TextExcerptOriginSchema = z.enum([
  'user', // 用户主动摘录
  'auto_extract' // 打开库内页后自动提炼
])

/** Text Excerpt MemoryItem 载荷。 */
export const TextExcerptPayloadSchema = z.object({
  /** 选区正文（摘录主内容） */
  selectedText: z.string().min(1),
  /** 摘录所在页 URL（可选；手动无网页来源时可缺） */
  sourceUrl: z.url().optional(),
  /** 页标题（手动未知时写空字符串，禁止伪造） */
  pageTitle: z.string(),
  /** 域名（无路径；有 sourceUrl 时可派生；手动无来源时可缺） */
  domain: z.string().min(1).optional(),
  /** 历史字段：选区前上下文（commonAncestorContainer 80 字符未规范化切片；保留兼容，≠ anchor.quote.prefix） */
  contextBefore: z.string().optional(),
  /** 历史字段：选区后上下文（commonAncestorContainer 80 字符未规范化切片；保留兼容，≠ anchor.quote.suffix） */
  contextAfter: z.string().optional(),
  /** 捕获侧原位锚点（三件套 + normVersion；存量/手动摘录可缺；不含 textFragment） */
  anchor: HighlightAnchorSchema.optional(),
  /** 非 URL 来源说明（会议记录、书名等；与 sourceUrl 互斥于写入侧） */
  sourceLabel: z.string().min(1).optional(),
  /**
   * 来源标记；缺省视为用户摘录（兼容旧数据与云同步）。
   * auto_extract = 打开页自动提炼，不参与自循环触发。
   */
  origin: TextExcerptOriginSchema.optional(),
  /**
   * 本机去重来源键（= getTextExcerptSourceIdentity；写入时填；旧行可缺，回填后进索引）。
   * 允许空串（无 URL/无 label 的手动摘录）。
   */
  dedupeSourceKey: z.string().optional()
})

export type TextExcerptPayload = z.infer<typeof TextExcerptPayloadSchema>

/** 从 URL 提取域名（纯函数）。 */
export function extractDomainFromUrl(url: string): string {
  return new URL(url).hostname
}
