/**
 * `memory_notes` / `memory_notes_meta` 的 Zod 形状与 key 工具。
 */

import { z } from 'zod'

import { SupportedMemoryItemTypeSchema } from '@/core/memory/memory-item-type'
import { DREAMING_SCHEMA_VERSION } from '@/core/dreaming/dreaming-constants'

/** 命题行主键：`` `${ownerId}\0${sourceMemoryItemId}\0${命题序号}` `` */
export function buildMemoryNoteId(
  ownerId: string,
  sourceMemoryItemId: string,
  propositionIndex: number
): string {
  return `${ownerId}\0${sourceMemoryItemId}\0${propositionIndex}`
}

/** 从命题 id 第三段解析序号；解析失败返回 null。 */
export function parsePropositionIndexFromNoteId(noteId: string): number | null {
  const parts = noteId.split('\0')
  if (parts.length < 3) {
    return null
  }
  const raw = parts[parts.length - 1]
  if (raw == null || raw === '') {
    return null
  }
  const index = Number(raw)
  if (!Number.isInteger(index) || index < 0) {
    return null
  }
  return index
}

/**
 * 拆命中键为裸 noteId + 后缀（`#literal` / `#semantic` / ``）。
 * 旧格式裸 noteId 无后缀，suffix 为 `''`。
 */
export function splitNoteHitKey(key: string): { noteId: string; suffix: string } {
  const hashIndex = key.indexOf('#')
  if (hashIndex === -1) {
    return { noteId: key, suffix: '' }
  }
  return { noteId: key.slice(0, hashIndex), suffix: key.slice(hashIndex) }
}

/**
 * 将命中键中的 noteId 改挂到 toOwnerId（保留 `#literal` / `#semantic` 后缀）。
 * 无法解析序号时原样返回。
 */
export function remapNoteHitCountKey(key: string, toOwnerId: string): string {
  const { noteId: baseNoteId, suffix } = splitNoteHitKey(key)
  const parts = baseNoteId.split('\0')
  if (parts.length < 3) {
    return key
  }
  const sourceMemoryItemId = parts[parts.length - 2]
  const index = parsePropositionIndexFromNoteId(baseNoteId)
  if (sourceMemoryItemId == null || sourceMemoryItemId === '' || index == null) {
    return key
  }
  return buildMemoryNoteId(toOwnerId, sourceMemoryItemId, index) + suffix
}

export const MemoryNoteRecordSchema = z.object({
  id: z.string().min(1),
  ownerId: z.string().uuid(),
  sourceMemoryItemId: z.string().uuid(),
  sourceType: SupportedMemoryItemTypeSchema,
  /** 命题正文。 */
  text: z.string().min(1),
  /**
   * 原文引用片段。无引用不入库——写函数另校；schema 允许空串以便解析脏行。
   */
  sourceQuote: z.string(),
  /** 可选 span 锚（与 sourceQuote 二选一即可满足引用门）。 */
  sourceSpan: z
    .object({
      start: z.number().int().nonnegative(),
      end: z.number().int().nonnegative()
    })
    .optional(),
  /** 命题自带 topic 词；仅检索信号，不参与 hasRecallTopicAnchor。 */
  topicAnchor: z.array(z.string()),
  embedding: z.array(z.number()).optional(),
  embeddingModel: z.string().min(1).optional(),
  embeddingDim: z.number().int().positive().optional(),
  dreamRunId: z.string().min(1),
  version: z.number().int().positive(),
  schemaVersion: z.number().int().positive(),
  /** 编译时源条目的 updatedAt；源 updatedAt 更大则命题脏。 */
  sourceUpdatedAt: z.string().datetime(),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime()
})

export type MemoryNoteRecord = z.infer<typeof MemoryNoteRecordSchema>

export const MemoryNotesMetaSchema = z.object({
  ownerId: z.string().uuid(),
  schemaVersion: z.number().int().positive(),
  builtAt: z.string().datetime().nullable(),
  itemCount: z.number().int().nonnegative(),
  dirty: z.boolean(),
  lastDreamRunId: z.string().nullable(),
  /** 本 run 已处理到的源 id；空串 = 尚未推进。 */
  lastCursor: z.string(),
  lastRunAt: z.string().datetime().nullable(),
  /** 命题级命中计数（设计稿 §9.2；自有计数，不得复用 settledCount）。旧行缺省时默认为 {}。 */
  noteHitCounts: z.record(z.string(), z.number().int().nonnegative()).default({}),
  /**
   * Q7：夜间编译累计 prompt token（花费/节省比分子）。
   * 可选 + default(0)：旧行可解析，不升 DREAMING_SCHEMA_VERSION（同 noteHitCounts）。
   */
  compilePromptTokensTotal: z.number().int().nonnegative().default(0),
  /** Q7：夜间编译累计 completion token。 */
  compileCompletionTokensTotal: z.number().int().nonnegative().default(0),
  /** Q7：夜间编译累计 total token（仅上游返回 total 时累加；禁止用 prompt+completion 推算）。 */
  compileTotalTokensTotal: z.number().int().nonnegative().default(0),
  /** Q7：成功拿到任一 usage 数字的编译调用次数（均值分母）。 */
  compileUsageCallCount: z.number().int().nonnegative().default(0),
  /**
   * empty 来源已处理标记：sourceMemoryItemId → 编译时源条目 updatedAt。
   * 无命题且标记未过期（源 updatedAt ≤ 标记）→ 不再入缺口；源内容前进后重新入队。
   * 可选 + default({})：旧行可解析，不升 DREAMING_SCHEMA_VERSION。
   */
  emptyCompileSourceUpdatedAt: z.record(z.string(), z.string().datetime()).default({})
})

export type MemoryNotesMeta = z.infer<typeof MemoryNotesMetaSchema>

/** 新建空 meta（脏，待首次 run）。 */
export function createEmptyMemoryNotesMeta(ownerId: string): MemoryNotesMeta {
  return {
    ownerId,
    schemaVersion: DREAMING_SCHEMA_VERSION,
    builtAt: null,
    itemCount: 0,
    dirty: true,
    lastDreamRunId: null,
    lastCursor: '',
    lastRunAt: null,
    noteHitCounts: {},
    compilePromptTokensTotal: 0,
    compileCompletionTokensTotal: 0,
    compileTotalTokensTotal: 0,
    compileUsageCallCount: 0,
    emptyCompileSourceUpdatedAt: {}
  }
}

/**
 * 引用门：须有非空 sourceQuote，或合法 sourceSpan（end > start）。
 * 不合规命题不得入库。
 */
export function hasMemoryNoteSourceCitation(input: {
  sourceQuote?: string | null
  sourceSpan?: { start: number; end: number } | null
}): boolean {
  const quote = typeof input.sourceQuote === 'string' ? input.sourceQuote.trim() : ''
  if (quote.length > 0) {
    return true
  }
  const span = input.sourceSpan
  if (span == null) {
    return false
  }
  return (
    Number.isFinite(span.start) &&
    Number.isFinite(span.end) &&
    span.start >= 0 &&
    span.end > span.start
  )
}
