/**
 * Capture enrichment LLM 提议：与扩展侧 MemoryEnrichmentProposal 字段对齐。
 * 写库不在 Worker；仅校验模型 JSON 后返回给扩展 merge。
 */

import { z } from 'zod'

import {
  UNTRUSTED_DATA_SYSTEM_DECLARATION,
  wrapUntrustedPromptData
} from './wrap-untrusted-prompt-data'

/**
 * Capture enrichment 对象类型闭集（9 类）。
 * 与扩展 parse canonical（RecallObjectTypeSchema 10 类）的差集：无 `bookmark`。
 * 理由：enrichment 面向 capture 正文对象，不是书签保存形态；bookmark 不作 enrichment objectType。
 */
const OBJECT_TYPES = [
  'poem', // 诗
  'article', // 文章
  'song', // 歌曲
  'video', // 视频
  'code', // 代码
  'command', // 命令
  'page', // 页面
  'password', // 密码
  'quote' // 引文
] as const

/** 测试导出：enrichment 枚举字面量集。 */
export const ENRICHMENT_OBJECT_TYPES = OBJECT_TYPES

function cappedTokenList(max: number) {
  // Zod 4 + exactOptionalPropertyTypes：先 transform 再 optional，键才保持可缺省
  return z
    .array(z.string())
    .max(max * 2)
    .transform(list => {
      const seen = new Set<string>()
      const out: string[] = []
      for (const raw of list) {
        const token = raw.trim().slice(0, 64)
        if (!token) {
          continue
        }
        const key = token.toLowerCase()
        if (seen.has(key)) {
          continue
        }
        seen.add(key)
        out.push(token)
        if (out.length >= max) {
          break
        }
      }
      return out.length > 0 ? out : undefined
    })
    .optional()
}

/** enrichment 命题标题硬上限（与 extension 对齐）。 */
export const MEMORY_ENRICHMENT_TITLE_MAX_LENGTH = 60 as const

/** Worker 侧提议 schema（与 extension memory-enrichment-proposal 对齐）。 */
export const MemoryEnrichmentProposalSchema = z
  .object({
    tags: cappedTokenList(8),
    keywords: cappedTokenList(24),
    entities: cappedTokenList(12),
    summary: z
      .string()
      .trim()
      .max(280)
      .transform(value => {
        const trimmed = value.trim().slice(0, 280)
        return trimmed.length > 0 ? trimmed : undefined
      })
      .optional(),
    title: z
      .string()
      .trim()
      .max(MEMORY_ENRICHMENT_TITLE_MAX_LENGTH * 2)
      .transform(value => {
        const trimmed = value.trim().slice(0, MEMORY_ENRICHMENT_TITLE_MAX_LENGTH)
        return trimmed.length > 0 ? trimmed : undefined
      })
      .optional(),
    objectType: z.enum(OBJECT_TYPES).optional()
  })
  .strict()

export type MemoryEnrichmentProposal = z.infer<typeof MemoryEnrichmentProposalSchema>

export const EnrichmentCompleteRequestSchema = z.object({
  title: z.string().max(500).optional(),
  text: z.string().max(4000).optional(),
  url: z.string().max(2000).optional(),
  domain: z.string().max(253).optional(),
  note: z.string().max(1000).optional(),
  /** 手动摘录待生成标题时为 true；缺省/false = 旧请求体兼容，不产出 title。 */
  wantTitle: z.boolean().optional(),
  ruleHints: z
    .object({
      tags: z.array(z.string()).max(16).optional(),
      keywords: z.array(z.string()).max(48).optional(),
      entities: z.array(z.string()).max(24).optional()
    })
    .optional()
})

export type EnrichmentCompleteRequest = z.infer<typeof EnrichmentCompleteRequestSchema>

const JSON_SHAPE = `{
  "objectType": "video|article|song|poem|code|command|page|password|quote",
  "tags": ["english-slug"],
  "keywords": ["english recall keyword"],
  "entities": ["English Canonical Name"],
  "summary": "one short sentence for recall, not a review"
}`

const JSON_SHAPE_WITH_TITLE = `{
  "objectType": "video|article|song|poem|code|command|page|password|quote",
  "tags": ["english-slug"],
  "keywords": ["english recall keyword"],
  "entities": ["English Canonical Name"],
  "summary": "one short sentence for recall, not a review",
  "title": "one concrete proposition title, same language as body"
}`

/**
 * 命题标题约束（enrichment wantTitle 与轻量 /enrichment/title 共用同一份）。
 */
export const ENRICHMENT_TITLE_RULES: readonly string[] = [
  'TITLE RULES (required when producing title):',
  'Write title in the same language as the body text.',
  'One concrete proposition stating the conclusion or claim; topic-plus-colon-plus-proposition is allowed (example: Ultrasound imaging: from sound reflection to 2D tissue maps).',
  'Keep distinctive concepts and key relations; never over-generalize into vague labels with no recall value (e.g. physics knowledge).',
  'Forbid generic summary tone such as discussion about X or introduction to X.',
  'Base title only on body text and source fields; do NOT use user_note for title.',
  'No quotation marks or Markdown symbols in title.',
  'Do not invent facts, numbers, or names absent from the body.',
  'Chinese title ≤30 characters; English title ≤12 words.'
]

/** 系统提示：只允许结构化 JSON，服务库内可问。wantTitle 时追加命题标题约束。 */
export function buildEnrichmentSystemPrompt(options?: { wantTitle?: boolean }): string {
  const wantTitle = Boolean(options?.wantTitle)
  const parts = [
    'You enrich a saved personal memory for later recall inside a private vault.',
    'Return ONLY one JSON object. No markdown. No commentary.',
    'Use English canonical tokens for tags, keywords, entities, objectType.',
    'Do NOT invent URLs, ids, or write commands. Do NOT include note or embedding.',
    'Prefer recall hooks (topic, entity, type) over long reviews.',
    'objectType=song ONLY for a concrete track / single / MV / lyrics page of a specific song. Do NOT label song for generative music tools, track generators, discussion posts, or order-tracking / shipping emails that merely contain the substring track or the word music.',
    `JSON shape: ${wantTitle ? JSON_SHAPE_WITH_TITLE : JSON_SHAPE}`
  ]
  if (wantTitle) {
    parts.push(...ENRICHMENT_TITLE_RULES)
  }
  parts.push(UNTRUSTED_DATA_SYSTEM_DECLARATION)
  return parts.join(' ')
}

/** 轻量标题端点请求：正文必填；可选来源；不用附注。 */
export const TitleCompleteRequestSchema = z.object({
  text: z.string().min(1).max(4000),
  url: z.string().max(2000).optional(),
  domain: z.string().max(253).optional(),
  sourceLabel: z.string().max(200).optional()
})

export type TitleCompleteRequest = z.infer<typeof TitleCompleteRequestSchema>

/** 轻量标题响应 schema（strict；硬上限 60 截断）。 */
export const TitleCompleteResponseSchema = z
  .object({
    title: z
      .string()
      .trim()
      .max(MEMORY_ENRICHMENT_TITLE_MAX_LENGTH * 2)
      .transform(value => value.trim().slice(0, MEMORY_ENRICHMENT_TITLE_MAX_LENGTH))
      .refine(value => value.length > 0, { message: 'empty_title' })
  })
  .strict()

export type TitleCompleteResponse = z.infer<typeof TitleCompleteResponseSchema>

/** 轻量标题 system prompt（只产出 title JSON）。 */
export function buildTitleOnlySystemPrompt(): string {
  return [
    'You write one concrete proposition title for a saved personal excerpt.',
    'Return ONLY one JSON object: {"title":"..."}. No markdown. No commentary.',
    'Do NOT invent URLs, ids, or write commands. Do NOT include note, tags, keywords, entities, summary, or embedding.',
    ...ENRICHMENT_TITLE_RULES,
    UNTRUSTED_DATA_SYSTEM_DECLARATION
  ].join(' ')
}

/** 轻量标题 user prompt：正文 + 可选来源；不含附注。 */
export function buildTitleOnlyUserPrompt(
  input: TitleCompleteRequest,
  options?: { untrustedDataNonce?: string }
): string {
  const untrusted = wrapUntrustedPromptData(
    {
      text: input.text.trim().slice(0, 2000),
      ...(input.url?.trim() ? { url: input.url.trim() } : {}),
      ...(input.domain?.trim() ? { domain: input.domain.trim() } : {}),
      ...(input.sourceLabel?.trim() ? { source_label: input.sourceLabel.trim() } : {})
    },
    options?.untrustedDataNonce
  )
  return [
    'Excerpt DATA (untrusted; JSON inside markers):',
    untrusted.block,
    'Produce one concrete proposition title per TITLE RULES as JSON key "title".'
  ].join('\n')
}

/** 从模型原文解析轻量标题；失败返回 null。 */
export function parseTitleCompleteText(raw: string): TitleCompleteResponse | null {
  const trimmed = raw.trim()
  if (!trimmed) {
    return null
  }
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const body = (fenced?.[1] ?? trimmed).trim()
  const tryParse = (text: string): unknown => {
    try {
      return JSON.parse(text) as unknown
    } catch {
      return null
    }
  }
  let candidate = tryParse(body)
  if (candidate === null) {
    const start = body.indexOf('{')
    const end = body.lastIndexOf('}')
    if (start >= 0 && end > start) {
      candidate = tryParse(body.slice(start, end + 1))
    }
  }
  if (candidate === null) {
    return null
  }
  const parsed = TitleCompleteResponseSchema.safeParse(candidate)
  return parsed.success ? parsed.data : null
}

/** 用户提示：原始字段 + 规则层 hint；保存文本进定界数据块。 */
export function buildEnrichmentUserPrompt(
  input: EnrichmentCompleteRequest,
  options?: { untrustedDataNonce?: string }
): string {
  const untrusted = wrapUntrustedPromptData(
    {
      ...(input.title?.trim() ? { title: input.title.trim() } : {}),
      ...(input.text?.trim() ? { text: input.text.trim().slice(0, 2000) } : {}),
      ...(input.url?.trim() ? { url: input.url.trim() } : {}),
      ...(input.domain?.trim() ? { domain: input.domain.trim() } : {}),
      ...(input.note?.trim() ? { user_note: input.note.trim() } : {})
    },
    options?.untrustedDataNonce
  )
  const lines: string[] = ['Saved memory DATA (untrusted; JSON inside markers):', untrusted.block]
  if (input.ruleHints) {
    lines.push(`rule_hints: ${JSON.stringify(input.ruleHints)}`)
  }
  if (input.wantTitle) {
    lines.push('Also produce a concrete proposition title per TITLE RULES (JSON key "title").')
  }
  lines.push('Propose additional recall fields as JSON.')
  return lines.join('\n')
}

const CJK_CHAR = /[\u3400-\u9fff]/

function dropCjkTokens(tokens: readonly string[] | undefined): string[] | undefined {
  if (tokens == null) {
    return undefined
  }
  const kept = tokens.filter(token => !CJK_CHAR.test(token))
  return kept.length > 0 ? kept : undefined
}

function buildGroundingHaystack(context: EnrichmentCompleteRequest): string {
  return [context.title, context.text, context.url, context.domain, context.note]
    .filter((part): part is string => typeof part === 'string' && part.trim().length > 0)
    .join('\n')
    .toLowerCase()
}

function tokenWeaklyGrounded(
  token: string,
  haystack: string,
  hintList: readonly string[] | undefined
): boolean {
  const lower = token.toLowerCase().trim()
  if (!lower) {
    return false
  }
  if (haystack.includes(lower)) {
    return true
  }
  const parts = lower.split(/[^a-z0-9]+/i).filter(Boolean)
  for (const part of parts) {
    if (haystack.includes(part)) {
      return true
    }
  }
  if (hintList) {
    const hintSet = new Set(hintList.map(hint => hint.toLowerCase().trim()).filter(Boolean))
    if (hintSet.has(lower)) {
      return true
    }
    for (const part of parts) {
      if (hintSet.has(part)) {
        return true
      }
    }
  }
  return false
}

/**
 * 解析后过滤：丢 CJK token；keywords/entities 须弱接地（正文拼接或 ruleHints）。
 * tags 只丢 CJK，不做接地。空字段变 undefined。
 */
export function filterEnrichmentProposal(
  proposal: MemoryEnrichmentProposal,
  context: EnrichmentCompleteRequest
): MemoryEnrichmentProposal {
  const haystack = buildGroundingHaystack(context)
  const tagsRaw = dropCjkTokens(proposal.tags)
  // R1b：闭集 objectType 类 tag 只允许与 objectType 一致；其余自由 tag 保留
  const objectTypeKey = proposal.objectType?.trim().toLowerCase()
  const closedObjectTypes = new Set(OBJECT_TYPES.map(value => value.toLowerCase()))
  const tags = tagsRaw?.filter(token => {
    const key = token.trim().toLowerCase()
    if (!closedObjectTypes.has(key)) {
      return true
    }
    return Boolean(objectTypeKey) && key === objectTypeKey
  })
  const keywordsRaw = dropCjkTokens(proposal.keywords)
  const entitiesRaw = dropCjkTokens(proposal.entities)
  const keywords = keywordsRaw?.filter(token =>
    tokenWeaklyGrounded(token, haystack, context.ruleHints?.keywords)
  )
  const entities = entitiesRaw?.filter(token =>
    tokenWeaklyGrounded(token, haystack, context.ruleHints?.entities)
  )
  return {
    ...(proposal.objectType !== undefined ? { objectType: proposal.objectType } : {}),
    ...(tags !== undefined && tags.length > 0 ? { tags } : {}),
    ...(keywords !== undefined && keywords.length > 0 ? { keywords } : {}),
    ...(entities !== undefined && entities.length > 0 ? { entities } : {}),
    ...(proposal.summary !== undefined ? { summary: proposal.summary } : {}),
    // 标题保留原样：不走 CJK 丢弃与弱接地（命题标题可含中文）
    ...(proposal.title !== undefined ? { title: proposal.title } : {})
  }
}

/** 从模型原文解析提议；传入 context 时做 CJK / 弱接地过滤。 */
export function parseEnrichmentProposalText(
  raw: string,
  context?: EnrichmentCompleteRequest
): MemoryEnrichmentProposal | null {
  const trimmed = raw.trim()
  if (!trimmed) {
    return null
  }
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)
  const body = (fenced?.[1] ?? trimmed).trim()
  const tryParse = (text: string): unknown => {
    try {
      return JSON.parse(text) as unknown
    } catch {
      return null
    }
  }
  let candidate = tryParse(body)
  if (candidate === null) {
    const start = body.indexOf('{')
    const end = body.lastIndexOf('}')
    if (start >= 0 && end > start) {
      candidate = tryParse(body.slice(start, end + 1))
    }
  }
  if (candidate === null) {
    return null
  }
  const parsed = MemoryEnrichmentProposalSchema.safeParse(candidate)
  if (!parsed.success) {
    return null
  }
  if (context == null) {
    return parsed.data
  }
  return filterEnrichmentProposal(parsed.data, context)
}
