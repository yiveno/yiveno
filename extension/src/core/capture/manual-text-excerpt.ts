/**
 * 手动摘录输入归一化：正文 / 派生标题 / 可选来源（URL 或说明）/ 可选附注。
 * 禁止为非 http(s) 文本伪造 href；附注只 trim、不静默截断超限。
 */

import { optionalProp } from '@/core/common/optional-props'
import { TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH } from '@/core/capture/text-excerpt-selection'
import { replaceMarkdownImagesWithAlt } from '@/core/excerpt-format/extract-markdown-images'
import type { MemoryTitleSource } from '@/core/memory/clues'
import { extractDomainFromUrl } from '@/core/memory/payload'

/** 手动录入派生标题上限（clues.title）。 */
export const MANUAL_TEXT_EXCERPT_TITLE_MAX_LENGTH = 80 as const

/** 手动来源输入上限（sourceUrl 或 sourceLabel）。 */
export const MANUAL_TEXT_EXCERPT_SOURCE_MAX_LENGTH = 200 as const

export interface NormalizedManualTextExcerpt {
  selectedText: string
  /** 写入 clues.title；用户填了用用户值，否则正文首行派生。 */
  title: string
  /** 标题来源：用户填了 = user，否则 = derived（异步 LLM 可改写）。 */
  titleSource: MemoryTitleSource
  /** 手动路径恒为空字符串，不拿首行冒充页标题。 */
  pageTitle: ''
  sourceUrl?: string
  domain?: string
  sourceLabel?: string
  /** 写入 clues.note；仅非空附注。 */
  note?: string
}

/**
 * 归一化手动摘录草稿。
 * 正文 trim 后为空 → null；正文上限与选区路径一致（10_000）。
 * 可选 title + titleSource：
 * - 显式 `llm` / `user` 且标题非空 → 保留该来源；
 * - 标题空或 `derived` / 缺省无标题 → 正文首行派生 + `derived`；
 * - 缺省 titleSource 且标题非空 → 兼容旧调用方，按 `user`。
 * 附注仅 trim；空/纯空白不带 note；不在此截断超限（由 wire schema 拒绝）。
 */
export function normalizeManualTextExcerpt(input: {
  text: string
  source?: string
  note?: string
  /** 可选标题；空则派生。 */
  title?: string
  /** 弹窗显式来源；缺省时非空 title → user。 */
  titleSource?: MemoryTitleSource
}): NormalizedManualTextExcerpt | null {
  const selectedText = input.text.trim().slice(0, TEXT_EXCERPT_SELECTED_TEXT_MAX_LENGTH)
  if (!selectedText) {
    return null
  }

  const rawTitle = input.title?.trim()
  let title: string
  let titleSource: MemoryTitleSource

  if (rawTitle && (input.titleSource === 'llm' || input.titleSource === 'user')) {
    title = truncateManualExcerptTitle(rawTitle)
    titleSource = input.titleSource
  } else if (rawTitle && input.titleSource === undefined) {
    title = truncateManualExcerptTitle(rawTitle)
    titleSource = 'user'
  } else {
    title = deriveManualExcerptTitle(selectedText)
    titleSource = 'derived'
  }

  const sourceFields = resolveManualSourceFields(input.source)
  const note = input.note?.trim()

  return {
    selectedText,
    title,
    titleSource,
    pageTitle: '',
    ...sourceFields,
    ...(note ? { note } : {})
  }
}

/** 超长截断并加省略号（计入上限）。 */
export function truncateManualExcerptTitle(
  text: string,
  maxLength: number = MANUAL_TEXT_EXCERPT_TITLE_MAX_LENGTH
): string {
  if (text.length <= maxLength) {
    return text
  }
  return `${text.slice(0, Math.max(1, maxLength - 1))}…`
}

/**
 * 取首个有效标题行：图片语法先投影为 alt；空 alt 行跳过。
 * 绝不把图片语法原文写入标题；全图无 alt 无正文 → 空串（由调用方走既有空标题兜底）。
 */
export function deriveManualExcerptTitle(selectedText: string): string {
  const projected = replaceMarkdownImagesWithAlt(selectedText)
  for (const line of projected.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (trimmed) {
      return truncateManualExcerptTitle(trimmed)
    }
  }
  return ''
}

/**
 * 来源 trim、上限 200：
 * - 空 → 无来源字段
 * - 可解析为 http/https → sourceUrl + domain
 * - 其余一律 sourceLabel（含 example.com、javascript: 等）
 */
function resolveManualSourceFields(source: string | undefined): {
  sourceUrl?: string
  domain?: string
  sourceLabel?: string
} {
  const trimmed = source?.trim().slice(0, MANUAL_TEXT_EXCERPT_SOURCE_MAX_LENGTH) ?? ''
  if (!trimmed) {
    return {}
  }

  const url = URL.parse(trimmed)
  if (url && (url.protocol === 'http:' || url.protocol === 'https:')) {
    const href = url.href
    return {
      sourceUrl: href,
      domain: extractDomainFromUrl(href)
    }
  }

  return { ...optionalProp('sourceLabel', trimmed) }
}

const PASTED_HTTP_URL_PATTERN = /https?:\/\/[^\s<>"'()（）【】《》]+/i
const TRAILING_URL_PUNCTUATION = /[.,;:!?，。；：！？\]}]+$/

export interface ExtractedManualPasteUrl {
  href: string
  domain: string
}

/**
 * 从手动粘贴文本中识别首个 http(s) 链接，供来源字段自动填充。
 * - 仅接受 http / https，绝不伪造非 http(s) 链接；
 * - 剥离句末中英文标点；超出来源上限时放弃自动填充，避免截断坏链。
 */
export function extractUrlFromManualPaste(text: string): ExtractedManualPasteUrl | null {
  const match = text.match(PASTED_HTTP_URL_PATTERN)
  if (!match) {
    return null
  }
  const raw = match[0].replace(TRAILING_URL_PUNCTUATION, '')
  const parsed = URL.parse(raw)
  if (!parsed || (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')) {
    return null
  }
  if (parsed.href.length > MANUAL_TEXT_EXCERPT_SOURCE_MAX_LENGTH) {
    return null
  }
  return {
    href: parsed.href,
    domain: extractDomainFromUrl(parsed.href)
  }
}
