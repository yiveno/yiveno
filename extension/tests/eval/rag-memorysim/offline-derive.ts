/**
 * E2 离线派生：真实 hosted Dreaming 编译命题 + MemorySim 可追溯锚（禁止 fake embed）。
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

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
import { sha256File, sha256Text, stableStringify } from './hash-util'
import { isInsufficientBalanceError } from './strong-config'
import { isTraceableQuote, memoryItemSourceText, memoryItemTitle } from './source-text'

const COMPILE_BATCH = 8
const DREAM_RUN_ID = 'rag-memorysim-e2-dreaming' as const
const ANCHOR_RUN_ID = 'rag-memorysim-e2-memory-sim' as const

export type DerivedPropositionRow = {
  sourceId: string
  status: string
  propositions: { text: string; sourceQuote: string; topicAnchor?: string[] }[]
}

export type DerivedPropositionsFile = {
  schemaVersion: 1
  kind: 'rag-memorysim-propositions'
  embedModel: typeof RAG_MS_EMBED_MODEL
  compileModel: string | null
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
    const err =
      typeof body === 'object' && body && 'error' in body
        ? JSON.stringify((body as { error: unknown }).error)
        : `http_${response.status}`
    if (/insufficient_balance/i.test(err)) {
      throw new Error(`insufficient_balance:${err}`)
    }
    throw new Error(`dreaming_compile_failed:${err}`)
  }
  const data = body as { results: DerivedPropositionRow[]; model?: string }
  return { model: data.model ?? null, results: data.results }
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
}): Promise<DerivedPropositionsFile> {
  mkdirSync(RAG_MS_DERIVED_DIR, { recursive: true })
  if (!input.force && existsSync(RAG_MS_PROPOSITIONS_PATH)) {
    const existing = JSON.parse(
      readFileSync(RAG_MS_PROPOSITIONS_PATH, 'utf8')
    ) as DerivedPropositionsFile
    if (
      existing.corpusSha256 === input.corpusSha256 &&
      existing.kind === 'rag-memorysim-propositions'
    ) {
      console.log('[rag-memorysim] reuse derived propositions', RAG_MS_PROPOSITIONS_PATH)
      return existing
    }
  }

  let compileModel: string | null = null
  let discardedUntraceable = 0
  const personas: DerivedPropositionsFile['personas'] = {}

  for (const block of input.personas) {
    console.log(`[rag-memorysim] derive propositions persona=${block.personaId}`)
    const sources = toDreamingSources(block.items)
    const byId = new Map(block.items.map(i => [i.id, i]))
    const rows: DerivedPropositionRow[] = []
    const compileAdaptive = async (batch: DreamingSource[]): Promise<void> => {
      try {
        const out = await compileDreamingBatch(input.apiBase, input.accessToken, batch)
        compileModel = out.model ?? compileModel
        for (const row of out.results) {
          const item = byId.get(row.sourceId)
          const sourceText = item ? memoryItemSourceText(item) : ''
          const kept = (row.propositions ?? []).filter(p => {
            const ok = isTraceableQuote(sourceText, p.sourceQuote)
            if (!ok) discardedUntraceable += 1
            return ok
          })
          rows.push({
            sourceId: row.sourceId,
            status: row.status ?? (kept.length > 0 ? 'ok' : 'empty'),
            propositions: kept
          })
        }
      } catch (error) {
        if (isInsufficientBalanceError(error)) throw error
        const msg = error instanceof Error ? error.message : String(error)
        if (/insufficient_balance/i.test(msg)) throw error
        if (!msg.includes('parse_failed') || batch.length === 1) {
          for (const s of batch) {
            rows.push({ sourceId: s.id, status: 'dropped', propositions: [] })
          }
          return
        }
        const mid = Math.ceil(batch.length / 2)
        await compileAdaptive(batch.slice(0, mid))
        await compileAdaptive(batch.slice(mid))
      }
    }
    for (let i = 0; i < sources.length; i += COMPILE_BATCH) {
      await compileAdaptive(sources.slice(i, i + COMPILE_BATCH))
      if ((i / COMPILE_BATCH) % 5 === 0) {
        console.log(
          `[rag-memorysim] propositions ${block.personaId} ${Math.min(i + COMPILE_BATCH, sources.length)}/${sources.length}`
        )
      }
    }

    const noteMeta: { noteId: string; inputText: string; sourceItemId: string }[] = []
    for (const row of rows) {
      const item = byId.get(row.sourceId)
      if (!item) continue
      row.propositions.forEach((prop, index) => {
        const noteId = buildMemoryNoteId(block.ownerId, row.sourceId, index)
        const inputText = buildPropositionEmbeddingText({
          text: prop.text,
          sourceQuote: prop.sourceQuote
        })
        if (inputText) noteMeta.push({ noteId, inputText, sourceItemId: row.sourceId })
      })
    }
    const embeddings =
      noteMeta.length === 0 ? [] : await input.embedTexts(noteMeta.map(n => n.inputText))
    personas[block.personaId] = {
      ownerId: block.ownerId,
      rows,
      noteEmbeddings: noteMeta.map((n, i) => ({
        noteId: n.noteId,
        inputText: n.inputText,
        embedding: embeddings[i]!
      }))
    }
  }

  const file: DerivedPropositionsFile = {
    schemaVersion: 1,
    kind: 'rag-memorysim-propositions',
    embedModel: RAG_MS_EMBED_MODEL,
    compileModel,
    corpusSha256: input.corpusSha256,
    discardedUntraceable,
    personas
  }
  writeFileSync(RAG_MS_PROPOSITIONS_PATH, `${stableStringify(file)}\n`, 'utf8')
  console.log(
    `[rag-memorysim] wrote propositions discardedUntraceable=${discardedUntraceable} → ${RAG_MS_PROPOSITIONS_PATH}`
  )
  return file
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
  console.log(
    `[rag-memorysim] wrote memory anchors discardedUntraceable=${discardedUntraceable} → ${RAG_MS_MEMORY_ANCHORS_PATH}`
  )
  return file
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
