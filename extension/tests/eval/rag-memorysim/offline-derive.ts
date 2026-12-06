/**
 * E2 离线派生：真实 hosted Dreaming 编译命题 + MemorySim 可追溯锚（禁止 fake embed）。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { buildPropositionEmbeddingText } from '@/core/dreaming/build-proposition-embedding-text'
import { DREAMING_SCHEMA_VERSION } from '@/core/dreaming/dreaming-constants'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  buildMemoryNoteId,
  type MemoryNoteRecord
} from '@/infrastructure/indexeddb/memory-notes-types'

import {
  RAG_MS_DERIVED_DIR,
  RAG_MS_EMBED_MODEL,
  RAG_MS_LLM_MODEL,
  RAG_MS_LLM_TEMPERATURE,
  RAG_MS_MEMORY_ANCHORS_PATH,
  RAG_MS_PROPOSITIONS_PATH
} from './constants'
// RAG_MS_LLM_MODEL 亦用于 deepseek_direct 命题编译标记
import { sha256File, sha256Text, stableStringify } from './hash-util'
import { isInsufficientBalanceError } from './strong-config'
import { isTraceableQuote, memoryItemSourceText, memoryItemTitle } from './source-text'

const COMPILE_BATCH = 8
const DREAM_RUN_ID = 'rag-memorysim-e2-dreaming' as const
const ANCHOR_RUN_ID = 'rag-memorysim-e2-memory-sim' as const
/** hosted dreaming 批失败重试（429 / 5xx / 网络）。 */
const COMPILE_RETRY_DELAYS_MS = [2000, 5000, 12000, 30000] as const

export type DerivedPropositionFailClass =
  | 'production_compile_omitted'
  | 'production_compile_empty'
  | 'production_compile_dropped'
  | 'eval_batch_error'
  | 'quota_rate_limit'
  | 'timeout_or_network'
  | 'parse_failed_unrecoverable'
  | 'source_text_insufficient'
  | 'other'

export type DerivedPropositionRow = {
  sourceId: string
  status: string
  propositions: { text: string; sourceQuote: string; topicAnchor?: string[] }[]
  /** eval 批失败 / 生产 status 的可解释分类（E2.1）。 */
  failClass?: DerivedPropositionFailClass
  /** 原始错误摘要（截断）；生产 status 可空。 */
  failReason?: string
  /** 0-based 批序号（本 persona 内）。 */
  batchIndex?: number
}

export type DerivedPropositionsFile = {
  schemaVersion: 1
  kind: 'rag-memorysim-propositions'
  embedModel: typeof RAG_MS_EMBED_MODEL
  compileModel: string | null
  /** hosted=Worker /api/ai/dreaming/complete；deepseek_direct=eval 直连（绕过日配额，不改生产）。 */
  compileTransport?: 'hosted' | 'deepseek_direct'
  corpusSha256: string
  discardedUntraceable: number
  personas: Record<
    string,
    {
      ownerId: string
      rows: DerivedPropositionRow[]
      noteEmbeddings: { noteId: string; inputText: string; embedding: number[] }[]
    }
  >
}

/** hosted 日配额耗尽：立即停，禁止空转重试。 */
export class DreamingDailyCapAbortError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DreamingDailyCapAbortError'
  }
}

export type MemorySimAnchor = {
  sourceItemId: string
  anchorText: string
  sourceQuote: string
}

export type DerivedMemoryAnchorsFile = {
  schemaVersion: 1
  kind: 'rag-memorysim-memory-anchors'
  embedModel: typeof RAG_MS_EMBED_MODEL
  generateConfig: {
    model: typeof RAG_MS_LLM_MODEL
    temperature: typeof RAG_MS_LLM_TEMPERATURE
    prompt: string
  }
  corpusSha256: string
  discardedUntraceable: number
  personas: Record<
    string,
    {
      ownerId: string
      anchors: MemorySimAnchor[]
      noteEmbeddings: {
        noteId: string
        inputText: string
        embedding: number[]
        sourceItemId: string
      }[]
    }
  >
}

export const MEMORY_SIM_ANCHOR_PROMPT = `You generate traceable memory-simulation recall anchors for a personal saved-item store.

Given ONE saved item (title + body), return JSON:
{
  "anchors": [
    { "anchorText": "<short cue a person might remember>", "sourceQuote": "<verbatim substring from the body/title>" }
  ]
}

Rules:
- Produce 1 to 2 anchors.
- Every sourceQuote MUST be copied verbatim from the provided title/body (substring).
- anchorText may paraphrase lightly but must not invent facts absent from the item.
- Prefer distinctive entities, titles, and concrete phrases.
- Output JSON only.

Item:
<<<ITEM>>>
`

type DreamingSource = {
  id: string
  type: 'bookmark' | 'text_excerpt'
  title?: string
  text: string
  note?: string
}

function classifyCompileError(message: string): DerivedPropositionFailClass {
  if (/insufficient_balance/i.test(message)) return 'other'
  if (/quota|daily_|deferred|http_429|rate.?limit/i.test(message)) return 'quota_rate_limit'
  if (/parse_failed/i.test(message)) return 'parse_failed_unrecoverable'
  if (/ETIMEDOUT|ECONNRESET|fetch failed|http_5\d\d|AbortError|timeout/i.test(message)) {
    return 'timeout_or_network'
  }
  return 'eval_batch_error'
}

function isDailyCapError(message: string): boolean {
  return /daily_cap_exceeded/i.test(message)
}

function isRetryableCompileError(message: string): boolean {
  // daily_cap 当日不会恢复 → 禁止重试空转
  if (isDailyCapError(message)) return false
  return /http_429|quota|deferred|rate.?limit|http_5\d\d|ETIMEDOUT|ECONNRESET|fetch failed|timeout/i.test(
    message
  )
}

/** 与 worker dreaming-compile-proposal 对齐的 eval 直连 prompt（只读镜像，不改生产）。 */
function buildEvalDreamingSystemPrompt(): string {
  return [
    'You compile saved user excerpts/bookmarks into atomic propositions for offline recall.',
    'Return ONLY valid JSON: {"results":[{"sourceId":"<uuid>","propositions":[{"text":"...","sourceQuote":"...","topicAnchor":["..."]}]}]}',
    'Each source: 1–3 propositions.',
    'Each proposition MUST include sourceQuote copied from the source text (verbatim substring).',
    'No citation → omit that proposition. Do not invent facts. Language of text may follow the source.',
    'topicAnchor: short topic words from the proposition (optional).',
    'Length limits: text ≤120 chars; sourceQuote ≤200 chars; topicAnchor at most 4 items, each ≤12 chars.'
  ].join(' ')
}

function buildEvalDreamingUserPrompt(sources: readonly DreamingSource[]): string {
  const blocks = sources.map((source, index) => {
    const lines = [
      `### source ${index + 1}`,
      `sourceId: ${source.id}`,
      `type: ${source.type}`,
      source.title ? `title: ${source.title}` : null,
      source.note ? `note: ${source.note}` : null,
      `text: ${source.text}`
    ].filter((line): line is string => line != null)
    return lines.join('\n')
  })
  return `Compile propositions for these sources:\n\n${blocks.join('\n\n')}`
}

async function compileDreamingBatch(
  apiBase: string,
  accessToken: string,
  sources: DreamingSource[]
): Promise<{ model: string | null; results: DerivedPropositionRow[] }> {
  const response = await fetch(`${apiBase}/api/ai/dreaming/complete`, {
    method: 'POST',
    headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({ sources })
  })
  const body: unknown = await response.json().catch(() => null)
  if (!response.ok || typeof body !== 'object' || body === null || !('results' in body)) {
    const errObj =
      typeof body === 'object' && body && 'error' in body
        ? (body as { error: unknown }).error
        : null
    const err =
      typeof errObj === 'string'
        ? errObj
        : errObj != null
          ? JSON.stringify(errObj)
          : `http_${response.status}`
    if (/insufficient_balance/i.test(err)) {
      throw new Error(`insufficient_balance:${err}`)
    }
    if (isDailyCapError(err) || (response.status === 429 && /daily_/i.test(err))) {
      throw new DreamingDailyCapAbortError(`dreaming_compile_failed:http_${response.status}:${err}`)
    }
    // 把 HTTP 状态带进消息，便于 retry / failClass
    throw new Error(`dreaming_compile_failed:http_${response.status}:${err}`)
  }
  const data = body as { results: DerivedPropositionRow[]; model?: string }
  return { model: data.model ?? null, results: data.results }
}

async function compileDreamingBatchWithRetry(
  apiBase: string,
  accessToken: string,
  sources: DreamingSource[]
): Promise<{ model: string | null; results: DerivedPropositionRow[] }> {
  let last: Error | null = null
  for (let attempt = 0; attempt <= COMPILE_RETRY_DELAYS_MS.length; attempt += 1) {
    try {
      return await compileDreamingBatch(apiBase, accessToken, sources)
    } catch (error) {
      if (error instanceof DreamingDailyCapAbortError) throw error
      last = error instanceof Error ? error : new Error(String(error))
      if (isInsufficientBalanceError(last) || /insufficient_balance/i.test(last.message)) {
        throw last
      }
      if (isDailyCapError(last.message)) {
        throw new DreamingDailyCapAbortError(last.message)
      }
      const retryable = isRetryableCompileError(last.message)
      if (!retryable || attempt === COMPILE_RETRY_DELAYS_MS.length) throw last
      const delay = COMPILE_RETRY_DELAYS_MS[attempt]!
      console.log(
        `[rag-memorysim] dreaming compile retry attempt=${attempt + 1} delayMs=${delay} err=${last.message.slice(0, 160)}`
      )
      await new Promise(r => setTimeout(r, delay))
    }
  }
  throw last ?? new Error('dreaming_compile_failed')
}

async function compileDreamingBatchDeepseekDirect(
  completeJson: (
    messages: { role: 'system' | 'user' | 'assistant'; content: string }[],
    taskKind: string
  ) => Promise<unknown>,
  sources: DreamingSource[]
): Promise<{ model: string | null; results: DerivedPropositionRow[] }> {
  const raw = await completeJson(
    [
      { role: 'system', content: buildEvalDreamingSystemPrompt() },
      { role: 'user', content: buildEvalDreamingUserPrompt(sources) }
    ],
    'dreaming_compile_eval'
  )
  const list =
    raw && typeof raw === 'object' && Array.isArray((raw as { results?: unknown }).results)
      ? ((raw as { results: unknown[] }).results as DerivedPropositionRow[])
      : null
  if (!list) throw new Error('dreaming_compile_failed:parse_failed:deepseek_direct_missing_results')
  const byRequest = new Set(sources.map(s => s.id))
  const results: DerivedPropositionRow[] = []
  const seen = new Set<string>()
  for (const row of list) {
    if (!row || typeof row !== 'object') continue
    const sourceId = typeof row.sourceId === 'string' ? row.sourceId : ''
    if (!sourceId || !byRequest.has(sourceId) || seen.has(sourceId)) continue
    seen.add(sourceId)
    const props = Array.isArray(row.propositions) ? row.propositions : []
    results.push({
      sourceId,
      status: props.length > 0 ? 'ok' : 'empty',
      propositions: props
        .filter(
          (p): p is { text: string; sourceQuote: string; topicAnchor?: string[] } =>
            !!p &&
            typeof p === 'object' &&
            typeof (p as { text?: unknown }).text === 'string' &&
            typeof (p as { sourceQuote?: unknown }).sourceQuote === 'string'
        )
        .map(p => ({
          text: p.text.trim(),
          sourceQuote: p.sourceQuote.trim(),
          ...(Array.isArray(p.topicAnchor) ? { topicAnchor: p.topicAnchor.map(String) } : {})
        }))
    })
  }
  for (const s of sources) {
    if (!seen.has(s.id)) {
      results.push({ sourceId: s.id, status: 'omitted', propositions: [] })
    }
  }
  return { model: RAG_MS_LLM_MODEL, results }
}

function annotateProductionFailClass(row: DerivedPropositionRow): DerivedPropositionRow {
  if (row.status === 'omitted') {
    return { ...row, failClass: 'production_compile_omitted' }
  }
  if (row.status === 'empty') {
    return {
      ...row,
      failClass: 'production_compile_empty'
    }
  }
  if (row.status === 'dropped') {
    return { ...row, failClass: 'production_compile_dropped' }
  }
  return row
}

function rowNeedsEvalRepair(row: DerivedPropositionRow): boolean {
  if (row.status === 'eval_batch_failed') return true
  // E2 历史：eval catch 把批失败写成 status=dropped 且无 failClass
  if (row.status === 'dropped' && row.failClass == null) return true
  if (row.failClass === 'eval_batch_error' || row.failClass === 'quota_rate_limit') return true
  if (row.failClass === 'timeout_or_network' || row.failClass === 'parse_failed_unrecoverable') {
    return true
  }
  return false
}

function toDreamingSources(items: readonly MemoryItem[]): DreamingSource[] {
  const out: DreamingSource[] = []
  for (const item of items) {
    if (item.deletedAt) continue
    const text = memoryItemSourceText(item)
    if (!text) continue
    const title = memoryItemTitle(item)
    const row: DreamingSource = {
      id: item.id,
      type: item.type === 'bookmark' ? 'bookmark' : 'text_excerpt',
      text
    }
    if (title) row.title = title
    if (item.clues.note) row.note = item.clues.note
    out.push(row)
  }
  return out
}

export function corpusShaFromFiles(paths: readonly string[]): string {
  return sha256Text(paths.map(p => `${p}:${sha256File(p)}`).join('\n'))
}

export async function ensureDerivedPropositions(input: {
  apiBase: string
  accessToken: string
  corpusSha256: string
  personas: { personaId: string; ownerId: string; items: MemoryItem[]; corpusPath: string }[]
  embedTexts: (texts: readonly string[]) => Promise<number[][]>
  force?: boolean
  /**
   * 只重编这些 persona（其余复用现有文件）。
   * 与 repairEvalFailures 可并用：未列出的 persona 若含 eval 失败行也会重编。
   */
  repairPersonaIds?: readonly string[]
  /** 自动重编含 eval_batch_failed / 历史无因 dropped 的 persona。 */
  repairEvalFailures?: boolean
  /**
   * hosted（默认）走 Worker 日配额；deepseek_direct 为 eval 绕过日配额的直连编译
   *（prompt 镜像 worker，不改生产代码）。
   */
  compileTransport?: 'hosted' | 'deepseek_direct'
  completeJson?: (
    messages: { role: 'system' | 'user' | 'assistant'; content: string }[],
    taskKind: string
  ) => Promise<unknown>
}): Promise<DerivedPropositionsFile> {
  mkdirSync(RAG_MS_DERIVED_DIR, { recursive: true })
  const transport = input.compileTransport ?? 'hosted'
  if (transport === 'deepseek_direct' && !input.completeJson) {
    throw new Error('deepseek_direct_requires_completeJson')
  }

  let existing: DerivedPropositionsFile | null = null
  if (existsSync(RAG_MS_PROPOSITIONS_PATH)) {
    try {
      existing = JSON.parse(
        readFileSync(RAG_MS_PROPOSITIONS_PATH, 'utf8')
      ) as DerivedPropositionsFile
    } catch {
      existing = null
    }
  }

  const repairSet = new Set(input.repairPersonaIds ?? [])
  const wantRepair = Boolean(input.force) || repairSet.size > 0 || Boolean(input.repairEvalFailures)

  if (
    !wantRepair &&
    existing &&
    existing.corpusSha256 === input.corpusSha256 &&
    existing.kind === 'rag-memorysim-propositions'
  ) {
    console.log('[rag-memorysim] reuse derived propositions', RAG_MS_PROPOSITIONS_PATH)
    return existing
  }

  if (wantRepair && existing && existing.corpusSha256 !== input.corpusSha256) {
    throw new Error(
      `propositions_corpus_sha_mismatch:existing=${existing.corpusSha256.slice(0, 12)} want=${input.corpusSha256.slice(0, 12)}`
    )
  }

  let compileModel: string | null = existing?.compileModel ?? null
  let discardedUntraceable = existing && !input.force ? existing.discardedUntraceable : 0
  const personas: DerivedPropositionsFile['personas'] =
    existing && !input.force ? { ...existing.personas } : {}

  const personasToCompile = input.personas.filter(block => {
    if (input.force) return true
    if (repairSet.has(block.personaId)) return true
    if (!input.repairEvalFailures) {
      return !existing?.personas[block.personaId]
    }
    const prior = existing?.personas[block.personaId]
    if (!prior) return true
    return prior.rows.some(rowNeedsEvalRepair)
  })

  console.log(
    `[rag-memorysim] derive propositions transport=${transport} compilePersonas=${personasToCompile.map(p => p.personaId).join(',') || '(none)'} reuseOthers=${!input.force}`
  )

  for (const block of personasToCompile) {
    console.log(`[rag-memorysim] derive propositions persona=${block.personaId}`)
    const allSources = toDreamingSources(block.items)
    const byId = new Map(block.items.map(i => [i.id, i]))
    const prior = existing?.personas[block.personaId]
    const priorBySource = new Map((prior?.rows ?? []).map(r => [r.sourceId, r]))
    // 行级修复：保留无需重编的旧行（含 embeddings）
    const keepRows: DerivedPropositionRow[] = []
    const repairSources: DreamingSource[] = []
    if (input.force || !prior) {
      repairSources.push(...allSources)
    } else {
      for (const s of allSources) {
        const old = priorBySource.get(s.id)
        if (old && !rowNeedsEvalRepair(old)) keepRows.push(old)
        else repairSources.push(s)
      }
    }
    console.log(
      `[rag-memorysim] persona=${block.personaId} keepRows=${keepRows.length} repairSources=${repairSources.length}`
    )

    const newRows: DerivedPropositionRow[] = []
    let batchIndex = 0
    let abortedDailyCap = false

    const ingestResults = (results: DerivedPropositionRow[], batchIdx: number): void => {
      for (const row of results) {
        const item = byId.get(row.sourceId)
        const sourceText = item ? memoryItemSourceText(item) : ''
        const kept = (row.propositions ?? []).filter(p => {
          const ok = isTraceableQuote(sourceText, p.sourceQuote)
          if (!ok) discardedUntraceable += 1
          return ok
        })
        const status = row.status ?? (kept.length > 0 ? 'ok' : 'empty')
        const annotated = annotateProductionFailClass({
          sourceId: row.sourceId,
          status,
          propositions: kept,
          batchIndex: batchIdx
        })
        if (
          annotated.status === 'empty' &&
          sourceText.trim().length > 0 &&
          sourceText.trim().length <= 50
        ) {
          annotated.failReason = annotated.failReason ?? 'source_text_short_le_50'
        }
        newRows.push(annotated)
      }
    }

    const compileAdaptive = async (batch: DreamingSource[], batchIdx: number): Promise<void> => {
      if (abortedDailyCap) {
        for (const s of batch) {
          newRows.push({
            sourceId: s.id,
            status: 'eval_batch_failed',
            propositions: [],
            failClass: 'quota_rate_limit',
            failReason: 'daily_cap_exceeded:aborted_remaining',
            batchIndex: batchIdx
          })
        }
        return
      }
      try {
        const out =
          transport === 'deepseek_direct'
            ? await compileDreamingBatchDeepseekDirect(input.completeJson!, batch)
            : await compileDreamingBatchWithRetry(input.apiBase, input.accessToken, batch)
        compileModel = out.model ?? compileModel
        ingestResults(out.results, batchIdx)
      } catch (error) {
        if (error instanceof DreamingDailyCapAbortError) {
          abortedDailyCap = true
          console.warn(
            `[rag-memorysim] daily_cap_exceeded → abort remaining batches persona=${block.personaId}`
          )
          for (const s of batch) {
            newRows.push({
              sourceId: s.id,
              status: 'eval_batch_failed',
              propositions: [],
              failClass: 'quota_rate_limit',
              failReason: error.message.slice(0, 300),
              batchIndex: batchIdx
            })
          }
          return
        }
        if (isInsufficientBalanceError(error)) throw error
        const msg = error instanceof Error ? error.message : String(error)
        if (/insufficient_balance/i.test(msg)) throw error
        if (msg.includes('parse_failed') && batch.length > 1) {
          const mid = Math.ceil(batch.length / 2)
          await compileAdaptive(batch.slice(0, mid), batchIdx)
          await compileAdaptive(batch.slice(mid), batchIdx)
          return
        }
        const failClass = classifyCompileError(msg)
        console.warn(
          `[rag-memorysim] propositions batch fail persona=${block.personaId} batch=${batchIdx} size=${batch.length} class=${failClass} err=${msg.slice(0, 200)}`
        )
        for (const s of batch) {
          newRows.push({
            sourceId: s.id,
            status: 'eval_batch_failed',
            propositions: [],
            failClass,
            failReason: msg.slice(0, 300),
            batchIndex: batchIdx
          })
        }
      }
    }

    for (let i = 0; i < repairSources.length; i += COMPILE_BATCH) {
      const idx = batchIndex
      batchIndex += 1
      await compileAdaptive(repairSources.slice(i, i + COMPILE_BATCH), idx)
      if (idx % 5 === 0) {
        console.log(
          `[rag-memorysim] propositions ${block.personaId} repair ${Math.min(i + COMPILE_BATCH, repairSources.length)}/${repairSources.length}`
        )
      }
    }

    // 合并 keep + new，按 allSources 顺序
    const mergedById = new Map<string, DerivedPropositionRow>()
    for (const r of keepRows) mergedById.set(r.sourceId, r)
    for (const r of newRows) mergedById.set(r.sourceId, r)
    const rows = allSources.map(
      s =>
        mergedById.get(s.id) ?? {
          sourceId: s.id,
          status: 'eval_batch_failed',
          propositions: [],
          failClass: 'other' as const,
          failReason: 'missing_after_merge'
        }
    )

    // embeddings：保留 keep 行的旧向量；只为新命题补 embed
    const priorEmbByNoteId = new Map((prior?.noteEmbeddings ?? []).map(e => [e.noteId, e]))
    const keepSourceIds = new Set(keepRows.map(r => r.sourceId))
    const noteMeta: { noteId: string; inputText: string; sourceItemId: string }[] = []
    const reusedEmb: { noteId: string; inputText: string; embedding: number[] }[] = []
    for (const row of rows) {
      const item = byId.get(row.sourceId)
      if (!item) continue
      row.propositions.forEach((prop, index) => {
        const noteId = buildMemoryNoteId(block.ownerId, row.sourceId, index)
        const inputText = buildPropositionEmbeddingText({
          text: prop.text,
          sourceQuote: prop.sourceQuote
        })
        if (!inputText) return
        const priorEmb = priorEmbByNoteId.get(noteId)
        if (keepSourceIds.has(row.sourceId) && priorEmb && priorEmb.inputText === inputText) {
          reusedEmb.push(priorEmb)
          return
        }
        noteMeta.push({ noteId, inputText, sourceItemId: row.sourceId })
      })
    }
    const embeddings =
      noteMeta.length === 0 ? [] : await input.embedTexts(noteMeta.map(n => n.inputText))
    personas[block.personaId] = {
      ownerId: block.ownerId,
      rows,
      noteEmbeddings: [
        ...reusedEmb,
        ...noteMeta.map((n, i) => ({
          noteId: n.noteId,
          inputText: n.inputText,
          embedding: embeddings[i]!
        }))
      ]
    }

    // 中途落盘，避免日配额中断丢进度
    const partial: DerivedPropositionsFile = {
      schemaVersion: 1,
      kind: 'rag-memorysim-propositions',
      embedModel: RAG_MS_EMBED_MODEL,
      compileModel,
      compileTransport: transport,
      corpusSha256: input.corpusSha256,
      discardedUntraceable,
      personas
    }
    writeFileSync(RAG_MS_PROPOSITIONS_PATH, `${stableStringify(partial)}\n`, 'utf8')
    writeDerivedPropositionsManifestSummary(partial)
    if (abortedDailyCap) {
      throw new DreamingDailyCapAbortError(
        `daily_cap_exceeded after persona=${block.personaId}; progress saved`
      )
    }
  }

  const file: DerivedPropositionsFile = {
    schemaVersion: 1,
    kind: 'rag-memorysim-propositions',
    embedModel: RAG_MS_EMBED_MODEL,
    compileModel,
    compileTransport: transport,
    corpusSha256: input.corpusSha256,
    discardedUntraceable,
    personas
  }
  writeFileSync(RAG_MS_PROPOSITIONS_PATH, `${stableStringify(file)}\n`, 'utf8')
  writeDerivedPropositionsManifestSummary(file)
  console.log(
    `[rag-memorysim] wrote propositions discardedUntraceable=${discardedUntraceable} transport=${transport} → ${RAG_MS_PROPOSITIONS_PATH}`
  )
  return file
}

/** 入库摘要：哈希/计数，不含 embedding 向量。 */
export function writeDerivedPropositionsManifestSummary(file: DerivedPropositionsFile): void {
  const perPersona: Record<
    string,
    {
      rows: number
      statusCounts: Record<string, number>
      failClassCounts: Record<string, number>
      sourcesWithProps: number
      coverage: number
      noteEmbeddingCount: number
    }
  > = {}
  for (const [pid, block] of Object.entries(file.personas)) {
    const statusCounts: Record<string, number> = {}
    const failClassCounts: Record<string, number> = {}
    let sourcesWithProps = 0
    for (const row of block.rows) {
      statusCounts[row.status] = (statusCounts[row.status] ?? 0) + 1
      if (row.failClass) {
        failClassCounts[row.failClass] = (failClassCounts[row.failClass] ?? 0) + 1
      }
      if ((row.propositions ?? []).length > 0) sourcesWithProps += 1
    }
    perPersona[pid] = {
      rows: block.rows.length,
      statusCounts,
      failClassCounts,
      sourcesWithProps,
      coverage: block.rows.length === 0 ? 0 : sourcesWithProps / block.rows.length,
      noteEmbeddingCount: block.noteEmbeddings.length
    }
  }
  const summary = {
    schemaVersion: 1,
    kind: 'rag-memorysim-propositions-summary',
    embedModel: file.embedModel,
    compileModel: file.compileModel,
    corpusSha256: file.corpusSha256,
    discardedUntraceable: file.discardedUntraceable,
    fileSha256: sha256File(RAG_MS_PROPOSITIONS_PATH),
    noteEmbeddingTotal: Object.values(file.personas).reduce(
      (s, p) => s + p.noteEmbeddings.length,
      0
    ),
    perPersona
  }
  writeFileSync(
    resolve(RAG_MS_DERIVED_DIR, 'propositions.summary.json'),
    `${stableStringify(summary)}\n`,
    'utf8'
  )
}

export async function ensureDerivedMemoryAnchors(input: {
  corpusSha256: string
  personas: { personaId: string; ownerId: string; items: MemoryItem[] }[]
  completeJson: (
    messages: { role: 'system' | 'user' | 'assistant'; content: string }[],
    taskKind: string
  ) => Promise<unknown>
  embedTexts: (texts: readonly string[]) => Promise<number[][]>
  force?: boolean
}): Promise<DerivedMemoryAnchorsFile> {
  mkdirSync(RAG_MS_DERIVED_DIR, { recursive: true })
  if (!input.force && existsSync(RAG_MS_MEMORY_ANCHORS_PATH)) {
    const existing = JSON.parse(
      readFileSync(RAG_MS_MEMORY_ANCHORS_PATH, 'utf8')
    ) as DerivedMemoryAnchorsFile
    if (
      existing.corpusSha256 === input.corpusSha256 &&
      existing.kind === 'rag-memorysim-memory-anchors'
    ) {
      console.log('[rag-memorysim] reuse derived memory anchors', RAG_MS_MEMORY_ANCHORS_PATH)
      return existing
    }
  }

  let discardedUntraceable = 0
  const personas: DerivedMemoryAnchorsFile['personas'] = {}

  for (const block of input.personas) {
    console.log(`[rag-memorysim] derive memory anchors persona=${block.personaId}`)
    const anchors: MemorySimAnchor[] = []
    let i = 0
    for (const item of block.items) {
      if (item.deletedAt) continue
      const sourceText = memoryItemSourceText(item)
      if (!sourceText) continue
      i += 1
      if (i % 50 === 0) {
        console.log(`[rag-memorysim] anchors ${block.personaId} ${i}/${block.items.length}`)
      }
      const title = memoryItemTitle(item)
      const itemBlob = `Title: ${title}\nBody: ${sourceText.slice(0, 2500)}`
      const prompt = MEMORY_SIM_ANCHOR_PROMPT.replace('<<<ITEM>>>', itemBlob)
      try {
        const raw = await input.completeJson(
          [{ role: 'user', content: prompt }],
          'memory_sim_anchor'
        )
        const list =
          raw && typeof raw === 'object' && Array.isArray((raw as { anchors?: unknown }).anchors)
            ? (raw as { anchors: unknown[] }).anchors
            : []
        for (const row of list.slice(0, 2)) {
          if (!row || typeof row !== 'object') continue
          const r = row as Record<string, unknown>
          const anchorText = typeof r.anchorText === 'string' ? r.anchorText.trim() : ''
          const sourceQuote = typeof r.sourceQuote === 'string' ? r.sourceQuote.trim() : ''
          if (!anchorText || !sourceQuote) {
            discardedUntraceable += 1
            continue
          }
          if (!isTraceableQuote(sourceText, sourceQuote) && !isTraceableQuote(title, sourceQuote)) {
            discardedUntraceable += 1
            continue
          }
          anchors.push({ sourceItemId: item.id, anchorText, sourceQuote })
        }
      } catch (error) {
        if (isInsufficientBalanceError(error)) throw error
        discardedUntraceable += 1
      }
    }

    const indexBySource = new Map<string, number>()
    const noteMeta: { noteId: string; inputText: string; sourceItemId: string }[] = []
    for (const a of anchors) {
      const index = indexBySource.get(a.sourceItemId) ?? 0
      indexBySource.set(a.sourceItemId, index + 1)
      const noteId = buildMemoryNoteId(block.ownerId, a.sourceItemId, index)
      const inputText = buildPropositionEmbeddingText({
        text: a.anchorText,
        sourceQuote: a.sourceQuote
      })
      if (inputText) noteMeta.push({ noteId, inputText, sourceItemId: a.sourceItemId })
    }
    const embeddings =
      noteMeta.length === 0 ? [] : await input.embedTexts(noteMeta.map(n => n.inputText))
    personas[block.personaId] = {
      ownerId: block.ownerId,
      anchors,
      noteEmbeddings: noteMeta.map((n, idx) => ({
        noteId: n.noteId,
        inputText: n.inputText,
        embedding: embeddings[idx]!,
        sourceItemId: n.sourceItemId
      }))
    }
  }

  const file: DerivedMemoryAnchorsFile = {
    schemaVersion: 1,
    kind: 'rag-memorysim-memory-anchors',
    embedModel: RAG_MS_EMBED_MODEL,
    generateConfig: {
      model: RAG_MS_LLM_MODEL,
      temperature: RAG_MS_LLM_TEMPERATURE,
      prompt: MEMORY_SIM_ANCHOR_PROMPT
    },
    corpusSha256: input.corpusSha256,
    discardedUntraceable,
    personas
  }
  writeFileSync(RAG_MS_MEMORY_ANCHORS_PATH, `${stableStringify(file)}\n`, 'utf8')
  writeDerivedMemoryAnchorsManifestSummary(file)
  console.log(
    `[rag-memorysim] wrote memory anchors discardedUntraceable=${discardedUntraceable} → ${RAG_MS_MEMORY_ANCHORS_PATH}`
  )
  return file
}

/** 入库摘要：哈希/计数，不含 embedding 向量。 */
export function writeDerivedMemoryAnchorsManifestSummary(file: DerivedMemoryAnchorsFile): void {
  const perPersona: Record<
    string,
    { anchors: number; sourcesWithAnchors: number; noteEmbeddingCount: number }
  > = {}
  for (const [pid, block] of Object.entries(file.personas)) {
    const sources = new Set(block.anchors.map(a => a.sourceItemId))
    perPersona[pid] = {
      anchors: block.anchors.length,
      sourcesWithAnchors: sources.size,
      noteEmbeddingCount: block.noteEmbeddings.length
    }
  }
  const summary = {
    schemaVersion: 1,
    kind: 'rag-memorysim-memory-anchors-summary',
    embedModel: file.embedModel,
    generateConfig: {
      model: file.generateConfig.model,
      temperature: file.generateConfig.temperature
      // prompt 省略：过长；完整 prompt 仍在本地 anchors 文件
    },
    corpusSha256: file.corpusSha256,
    discardedUntraceable: file.discardedUntraceable,
    fileSha256: sha256File(RAG_MS_MEMORY_ANCHORS_PATH),
    noteEmbeddingTotal: Object.values(file.personas).reduce(
      (s, p) => s + p.noteEmbeddings.length,
      0
    ),
    perPersona
  }
  writeFileSync(
    resolve(RAG_MS_DERIVED_DIR, 'memory-anchors.summary.json'),
    `${stableStringify(summary)}\n`,
    'utf8'
  )
}

export function propositionsToNotes(
  personaId: string,
  file: DerivedPropositionsFile,
  items: readonly MemoryItem[]
): {
  notes: MemoryNoteRecord[]
  embeddings: Parameters<typeof import('./stubs/eval-notes-store').setEvalNoteEmbeddings>[0]
} {
  const block = file.personas[personaId]
  if (!block) return { notes: [], embeddings: [] }
  const byId = new Map(items.map(i => [i.id, i]))
  const notes: MemoryNoteRecord[] = []
  for (const row of block.rows) {
    const item = byId.get(row.sourceId)
    if (!item) continue
    row.propositions.forEach((prop, index) => {
      notes.push({
        id: buildMemoryNoteId(block.ownerId, row.sourceId, index),
        ownerId: block.ownerId,
        sourceMemoryItemId: row.sourceId,
        sourceType: item.type,
        text: prop.text,
        sourceQuote: prop.sourceQuote,
        topicAnchor: prop.topicAnchor ? [...prop.topicAnchor] : [],
        dreamRunId: DREAM_RUN_ID,
        version: 1,
        schemaVersion: DREAMING_SCHEMA_VERSION,
        sourceUpdatedAt: item.updatedAt,
        createdAt: item.updatedAt,
        updatedAt: item.updatedAt
      })
    })
  }
  const embByNoteId = new Map(block.noteEmbeddings.map(e => [e.noteId, e]))
  const embeddings = notes
    .map(n => {
      const e = embByNoteId.get(n.id)
      if (!e) return null
      return {
        id: e.noteId,
        embedding: e.embedding,
        ownerId: block.ownerId,
        sourceMemoryItemId: n.sourceMemoryItemId,
        inputText: e.inputText
      }
    })
    .filter((x): x is NonNullable<typeof x> => x != null)
  return { notes, embeddings }
}

export function memoryAnchorsToNotes(
  personaId: string,
  file: DerivedMemoryAnchorsFile,
  items: readonly MemoryItem[]
): {
  notes: MemoryNoteRecord[]
  embeddings: {
    id: string
    embedding: number[]
    ownerId: string
    sourceMemoryItemId: string
    inputText: string
  }[]
  discarded: number
} {
  const block = file.personas[personaId]
  if (!block) return { notes: [], embeddings: [], discarded: 0 }
  const byId = new Map(items.map(i => [i.id, i]))
  const notes: MemoryNoteRecord[] = []
  const indexBySource = new Map<string, number>()
  for (const anchor of block.anchors) {
    const item = byId.get(anchor.sourceItemId)
    if (!item) continue
    const index = indexBySource.get(anchor.sourceItemId) ?? 0
    indexBySource.set(anchor.sourceItemId, index + 1)
    notes.push({
      id: buildMemoryNoteId(block.ownerId, anchor.sourceItemId, index),
      ownerId: block.ownerId,
      sourceMemoryItemId: anchor.sourceItemId,
      sourceType: item.type,
      text: anchor.anchorText,
      sourceQuote: anchor.sourceQuote,
      topicAnchor: [],
      dreamRunId: ANCHOR_RUN_ID,
      version: 1,
      schemaVersion: DREAMING_SCHEMA_VERSION,
      sourceUpdatedAt: item.updatedAt,
      createdAt: item.updatedAt,
      updatedAt: item.updatedAt
    })
  }
  const embByNoteId = new Map(block.noteEmbeddings.map(e => [e.noteId, e]))
  const embeddings = notes
    .map(n => {
      const e = embByNoteId.get(n.id)
      if (!e) return null
      return {
        id: e.noteId,
        embedding: e.embedding,
        ownerId: block.ownerId,
        sourceMemoryItemId: n.sourceMemoryItemId,
        inputText: e.inputText
      }
    })
    .filter((x): x is NonNullable<typeof x> => x != null)
  return { notes, embeddings, discarded: 0 }
}
