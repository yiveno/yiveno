/**
 * 云端只读 MCP：对已同步 Memory 做关键词扫描 → evidence 形态（非 Hybrid）。
 * 扫描上限与 sync 批量对齐，禁止全库 dump 响应。
 * 分词：拉丁 + 中文/非 ASCII；停用词过滤；命中须全词或强证据（禁止 score>0 即回无关摘录）。
 */

import { z } from 'zod'

import { pullMemoryItems } from '../../data-access/memory-items'
import type { MemoryItem } from '../../schemas/memory-item'
import type { Env } from '../../types/env'
import { info } from '../../utils/logger'

/** 单次云端 MCP 扫描条数硬顶。 */
export const MCP_CLOUD_SCAN_LIMIT = 2000 as const

const EvidenceTextExcerptSchema = z.object({
  id: z.string().uuid(),
  type: z.literal('text_excerpt'),
  createdAt: z.string().datetime(),
  // 与 TextExcerptPayloadSchema 对齐：手动摘录可无来源
  sourceUrl: z.string().url().optional(),
  selectedText: z.string(),
  pageTitle: z.string(),
  domain: z.string().optional(),
  note: z.string().optional()
})

const EvidenceBookmarkSchema = z.object({
  id: z.string().uuid(),
  type: z.literal('bookmark'),
  createdAt: z.string().datetime(),
  url: z.string().url(),
  title: z.string(),
  domain: z.string(),
  note: z.string().optional()
})

export const McpEvidenceItemSchema = z.discriminatedUnion('type', [
  EvidenceTextExcerptSchema,
  EvidenceBookmarkSchema
])

export type McpEvidenceItem = z.infer<typeof McpEvidenceItemSchema>

export const McpCloudDetailExportSchema = z.object({
  version: z.literal(1),
  exportedAt: z.string().datetime(),
  items: z.array(McpEvidenceItemSchema).min(1).max(5)
})

export type McpCloudDetailExport = z.infer<typeof McpCloudDetailExportSchema>

export const McpRecallArgsSchema = z.object({
  clue: z.string().trim().min(1).max(500),
  limit: z.number().int().min(1).max(5).optional()
})

/** 英文停用词（闭集；无内容别名）。 */
const MCP_STOPWORDS_LATIN = new Set([
  'a',
  'an',
  'the',
  'to',
  'of',
  'in',
  'on',
  'at',
  'for',
  'and',
  'or',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'am',
  'i',
  'me',
  'my',
  'you',
  'your',
  'it',
  'its',
  'this',
  'that',
  'with',
  'from',
  'about',
  'into',
  'over',
  'find',
  'looking',
  'look',
  'please',
  'something',
  'stuff',
  'things',
  'thing'
])

/** 中文停用 / 包装词（闭集）。 */
const MCP_STOPWORDS_CJK = new Set([
  '的',
  '了',
  '是',
  '在',
  '我',
  '你',
  '他',
  '她',
  '它',
  '们',
  '这',
  '那',
  '有',
  '和',
  '与',
  '或',
  '也',
  '就',
  '都',
  '而',
  '及',
  '把',
  '被',
  '让',
  '给',
  '对',
  '从',
  '到',
  '为',
  '以',
  '找',
  '找找',
  '寻找',
  '关于',
  '有关',
  '东西',
  '事儿',
  '什么',
  '哪个',
  '哪些',
  '一篇',
  '那个',
  '这个',
  '帮我',
  '请'
])

const CJK_CHAR = /[\u3400-\u9fff\uf900-\ufaff]/
const LATIN_TOKEN = /[a-z0-9]{2,}/g
/** 连续汉字段（≥2）。 */
const CJK_RUN = /[\u3400-\u9fff\uf900-\ufaff]{2,}/g

function isStopword(token: string): boolean {
  if (MCP_STOPWORDS_LATIN.has(token)) {
    return true
  }
  if (MCP_STOPWORDS_CJK.has(token)) {
    return true
  }
  return false
}

/**
 * 从口语线索拆出检索 token：拉丁 ≥2 字符；中文连续段 + 段内 bigram。
 * 过滤停用词；无内容别名表。
 */
export function tokenizeMcpClue(clue: string): string[] {
  const lower = clue.toLowerCase()
  const out: string[] = []
  const seen = new Set<string>()

  const push = (raw: string): void => {
    const token = raw.trim().toLowerCase()
    if (token.length < 2 || isStopword(token) || seen.has(token)) {
      return
    }
    seen.add(token)
    out.push(token)
  }

  for (const match of lower.matchAll(LATIN_TOKEN)) {
    push(match[0] ?? '')
  }

  for (const match of clue.matchAll(CJK_RUN)) {
    const run = (match[0] ?? '').trim()
    if (!run) {
      continue
    }
    // 整段（短主题如「部署清单」「代码」）
    if (run.length <= 8) {
      push(run)
    }
    // bigram：提高部分匹配召回，仍过停用词
    if (run.length >= 3) {
      for (let i = 0; i < run.length - 1; i += 1) {
        push(run.slice(i, i + 2))
      }
    }
  }

  return out
}

function itemHaystack(item: MemoryItem): string {
  const parts: string[] = [
    item.clues.note ?? '',
    ...(item.clues.keywords ?? []),
    ...(item.clues.tags ?? []),
    ...(item.clues.entities ?? []),
    item.clues.domain ?? '',
    item.clues.title ?? ''
  ]
  if (item.type === 'bookmark') {
    parts.push(item.payload.title, item.payload.url, item.payload.domain)
  } else {
    parts.push(
      item.payload.selectedText,
      item.payload.pageTitle,
      item.payload.sourceUrl ?? '',
      item.payload.domain ?? '',
      item.payload.sourceLabel ?? ''
    )
  }
  return parts.join(' ').toLowerCase()
}

/** 强证据字段（标题 / 附注 / keywords）：命中加权。 */
function itemStrongHaystack(item: MemoryItem): string {
  const parts: string[] = [
    item.clues.note ?? '',
    ...(item.clues.keywords ?? []),
    item.clues.title ?? ''
  ]
  if (item.type === 'bookmark') {
    parts.push(item.payload.title)
  } else {
    parts.push(item.payload.pageTitle)
  }
  return parts.join(' ').toLowerCase()
}

/**
 * 拉丁：整词边界命中；中文：子串命中。
 * 返回 0（未命中）/ 1（正文）/ 2（强字段）。
 */
function tokenHitWeight(hay: string, strongHay: string, token: string): number {
  const isCjk = CJK_CHAR.test(token)
  if (isCjk) {
    if (strongHay.includes(token)) {
      return 2
    }
    if (hay.includes(token)) {
      return 1
    }
    return 0
  }
  // 拉丁全词：非字母数字边界
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const wordRe = new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i')
  if (wordRe.test(strongHay)) {
    return 2
  }
  if (wordRe.test(hay)) {
    return 1
  }
  return 0
}

/**
 * 打分：每 token 命中累加；须达最低门槛才入选。
 * 门槛 = max(1, ceil(tokenCount/2))，且至少一枚强证据或全 token 命中。
 */
export function scoreMcpItem(
  item: MemoryItem,
  tokens: string[]
): { score: number; hitCount: number; strongHits: number } {
  if (tokens.length === 0) {
    return { score: 0, hitCount: 0, strongHits: 0 }
  }
  const hay = itemHaystack(item)
  const strongHay = itemStrongHaystack(item)
  let score = 0
  let hitCount = 0
  let strongHits = 0
  for (const token of tokens) {
    const weight = tokenHitWeight(hay, strongHay, token)
    if (weight === 0) {
      continue
    }
    hitCount += 1
    score += weight
    if (weight >= 2) {
      strongHits += 1
    }
  }
  return { score, hitCount, strongHits }
}

/** 是否达到交付门槛（杜绝 score>0 即回无关摘录）。 */
export function meetsMcpHitThreshold(
  scored: { score: number; hitCount: number; strongHits: number },
  tokenCount: number
): boolean {
  if (scored.score <= 0 || tokenCount === 0) {
    return false
  }
  const minHits = Math.max(1, Math.ceil(tokenCount / 2))
  if (scored.hitCount < minHits) {
    return false
  }
  // 单 token：必须强证据（标题/附注/keywords）
  if (tokenCount === 1) {
    return scored.strongHits >= 1
  }
  // 多 token：全命中，或至少一枚强证据且过半命中
  return scored.hitCount === tokenCount || scored.strongHits >= 1
}

function toEvidenceItem(item: MemoryItem): McpEvidenceItem {
  const note = item.clues.note?.trim() || undefined
  if (item.type === 'text_excerpt') {
    return EvidenceTextExcerptSchema.parse({
      id: item.id,
      type: 'text_excerpt',
      createdAt: item.createdAt,
      sourceUrl: item.payload.sourceUrl,
      selectedText: item.payload.selectedText,
      pageTitle: item.payload.pageTitle,
      domain: item.payload.domain,
      ...(note ? { note } : {})
    })
  }
  return EvidenceBookmarkSchema.parse({
    id: item.id,
    type: 'bookmark',
    createdAt: item.createdAt,
    url: item.payload.url,
    title: item.payload.title,
    domain: item.payload.domain,
    ...(note ? { note } : {})
  })
}

/** 渲染 Markdown（与扩展 detail export 语气一致）。 */
export function renderMcpDetailExportMarkdown(pack: McpCloudDetailExport): string {
  const lines = ['# Yiveno detail export', '', `Exported: ${pack.exportedAt}`, '']
  pack.items.forEach((item, index) => {
    const n = index + 1
    if (item.type === 'text_excerpt') {
      lines.push(`## ${n}. Text excerpt`, '', `- **ID:** \`${item.id}\``)
      // 无来源时整行省略，禁止写出 undefined / 编造 URL
      if (item.sourceUrl) {
        lines.push(`- **Source:** [${item.pageTitle}](${item.sourceUrl})`)
      }
      lines.push('')
      if (item.note) {
        lines.push(`- **Note:** ${item.note}`, '')
      }
      lines.push(`> ${item.selectedText}`, '')
      return
    }
    lines.push(
      `## ${n}. Bookmark`,
      '',
      `- **ID:** \`${item.id}\``,
      `- **Title:** ${item.title}`,
      `- **URL:** ${item.url}`,
      ''
    )
    if (item.note) {
      lines.push(`- **Note:** ${item.note}`, '')
    }
  })
  return lines.join('\n')
}

/**
 * 拉取云端未软删 Memory，关键词打分，返回 top limit。
 * @returns null 表示无线索命中
 */
export async function recallCloudKeywordEvidence(
  env: Env,
  ownerId: string,
  clue: string,
  limit: number
): Promise<McpCloudDetailExport | null> {
  const tokens = tokenizeMcpClue(clue)
  // MCP 扫描软顶：显式 truncate，不假装已拉全库（与同步 pull 的 fail-closed 分途）
  const pulled = await pullMemoryItems(env, ownerId, MCP_CLOUD_SCAN_LIMIT, {
    onOverflow: 'truncate'
  })
  // MCP 扫描：非法行跳过继续（与同步 pull 的 fail-closed 分途）
  const active = pulled.items.filter(item => !item.deletedAt)

  if (tokens.length === 0) {
    info('[Mcp] 云端关键词召回：分词为空', {
      ownerId,
      scanned: active.length
    })
    return null
  }

  const ranked = active
    .map(item => {
      const scored = scoreMcpItem(item, tokens)
      return { item, ...scored }
    })
    .filter(row => meetsMcpHitThreshold(row, tokens.length))
    .sort((a, b) => b.score - a.score || b.item.updatedAt.localeCompare(a.item.updatedAt))
    .slice(0, Math.min(limit, 5))

  info('[Mcp] 云端关键词召回', {
    ownerId,
    tokenCount: tokens.length,
    scanned: active.length,
    hitCount: ranked.length
  })

  if (ranked.length === 0) {
    return null
  }

  return McpCloudDetailExportSchema.parse({
    version: 1,
    exportedAt: new Date().toISOString(),
    items: ranked.map(row => toEvidenceItem(row.item))
  })
}
