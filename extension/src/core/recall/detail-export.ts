/**
 * Detail export（详情导出）：多选 MemoryItem → JSON + Markdown（§5.10.4 · ADR-008）。
 */

import { z } from 'zod'

import { stripSignedUrlQueryParams } from '@/core/excerpt-format/excerpt-media-url'
import type { MemoryItem } from '@/core/memory/memory-item'
import { HighlightAnchorSchema } from '@/core/memory/payload'
import { DETAIL_EXPORT_MIN_ITEMS } from '@/core/recall/detail-export-limits'

export { MCP_DETAIL_EXPORT_MAX_ITEMS } from '@/core/recall/detail-export-limits'

const detailExportExcerptItemSchema = z.object({
  id: z.string().uuid(),
  type: z.literal('text_excerpt'),
  createdAt: z.string().datetime(),
  sourceUrl: z.string().url().optional(),
  selectedText: z.string().min(1),
  pageTitle: z.string(),
  domain: z.string().min(1).optional(),
  sourceLabel: z.string().min(1).optional(),
  note: z.string().optional(),
  anchor: HighlightAnchorSchema.optional()
})

const detailExportBookmarkItemSchema = z.object({
  id: z.string().uuid(),
  type: z.literal('bookmark'),
  createdAt: z.string().datetime(),
  url: z.string().url(),
  title: z.string().min(1),
  domain: z.string().min(1),
  note: z.string().optional()
})

export const DetailExportItemSchema = z.discriminatedUnion('type', [
  detailExportExcerptItemSchema,
  detailExportBookmarkItemSchema
])

export type DetailExportItem = z.infer<typeof DetailExportItemSchema>

export const DetailExportSchema = z.object({
  version: z.literal(1),
  exportedAt: z.string().datetime(),
  items: z.array(DetailExportItemSchema).min(DETAIL_EXPORT_MIN_ITEMS)
})

export type DetailExport = z.infer<typeof DetailExportSchema>

/** 校验导出条数是否合法（≥1）。 */
export function validateDetailExportSelectionCount(count: number): boolean {
  return count >= DETAIL_EXPORT_MIN_ITEMS
}

/** 单条 MemoryItem → Detail export 条目（出处 URL 去签；正文改写交给导出管线）。 */
export function mapMemoryItemToDetailExportItem(item: MemoryItem): DetailExportItem {
  const note = item.clues.note?.trim() || undefined
  if (item.type === 'text_excerpt') {
    const sourceLabel = item.payload.sourceLabel?.trim() || undefined
    const sourceUrl = item.payload.sourceUrl
      ? stripSignedUrlQueryParams(item.payload.sourceUrl)
      : undefined
    return {
      id: item.id,
      type: 'text_excerpt',
      createdAt: item.createdAt,
      // 暂保留原文以便匹配本机 ref / 判定曾签名；返回前再 sanitize
      selectedText: item.payload.selectedText,
      pageTitle: item.payload.pageTitle,
      ...(sourceUrl ? { sourceUrl } : {}),
      ...(item.payload.domain ? { domain: item.payload.domain } : {}),
      ...(sourceLabel ? { sourceLabel } : {}),
      ...(note ? { note } : {}),
      ...(item.payload.anchor ? { anchor: item.payload.anchor } : {})
    }
  }
  return {
    id: item.id,
    type: 'bookmark',
    createdAt: item.createdAt,
    url: stripSignedUrlQueryParams(item.payload.url),
    title: item.payload.title,
    domain: item.payload.domain,
    ...(note ? { note } : {})
  }
}

/** 由已选 MemoryItem 构建 Detail export（调用方须保证 ≥1 条且未软删）。 */
export function buildDetailExport(
  items: MemoryItem[],
  exportedAt: string = new Date().toISOString()
): DetailExport {
  const mapped = items.map(mapMemoryItemToDetailExportItem)
  return DetailExportSchema.parse({
    version: 1,
    exportedAt,
    items: mapped
  })
}

function formatIsoForMarkdown(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) {
    return iso
  }
  // Markdown 人读展示固定 en-US（非 UI locale）。机器交换用 ISO datetime 字段，见 Yiveno-国际化-CN-NA.md §5.1
  return date.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short'
  })
}

function renderExcerptMarkdown(
  item: DetailExportItem & { type: 'text_excerpt' },
  index: number
): string {
  const lines = [
    `## ${index}. Text excerpt`,
    '',
    `- **ID:** \`${item.id}\``,
    `- **Saved:** ${formatIsoForMarkdown(item.createdAt)}`
  ]
  if (item.sourceUrl) {
    const safeSource = stripSignedUrlQueryParams(item.sourceUrl)
    const linkText =
      item.pageTitle.trim() || item.sourceLabel?.trim() || item.domain?.trim() || safeSource
    lines.push(`- **Source:** [${linkText}](${safeSource})`)
  } else if (item.sourceLabel?.trim()) {
    lines.push(`- **Source:** ${item.sourceLabel.trim()}`)
  }
  if (item.domain) {
    lines.push(`- **Domain:** ${item.domain}`)
  }
  if (item.note) {
    lines.push(`- **Note:** ${item.note}`)
  }
  lines.push('', '> ' + item.selectedText.replace(/\n/g, '\n> '), '')
  return lines.join('\n')
}

function renderBookmarkMarkdown(
  item: DetailExportItem & { type: 'bookmark' },
  index: number
): string {
  const lines = [
    `## ${index}. Bookmark`,
    '',
    `- **ID:** \`${item.id}\``,
    `- **Saved:** ${formatIsoForMarkdown(item.createdAt)}`,
    `- **Title:** ${item.title}`,
    `- **URL:** ${item.url}`,
    `- **Domain:** ${item.domain}`
  ]
  if (item.note) {
    lines.push(`- **Note:** ${item.note}`)
  }
  lines.push('')
  return lines.join('\n')
}

/** 与 JSON 同源的 Markdown 视图（美式英语固定文案）。 */
export function renderDetailExportMarkdown(pack: DetailExport): string {
  const header = [
    '# Yiveno detail export',
    '',
    `Exported: ${formatIsoForMarkdown(pack.exportedAt)}`,
    '',
    'Selected traces only — not a full vault export.',
    ''
  ]
  const body = pack.items.map((item, index) => {
    if (item.type === 'text_excerpt') {
      return renderExcerptMarkdown(item, index + 1)
    }
    return renderBookmarkMarkdown(item, index + 1)
  })
  return [...header, ...body].join('\n').trimEnd() + '\n'
}

/** 解析并校验 Detail export JSON。 */
export function parseDetailExport(value: unknown): DetailExport {
  return DetailExportSchema.parse(value)
}
