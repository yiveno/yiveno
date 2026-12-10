/**
 * 命题模板确定性生成（零 LLM）。
 * 全覆盖态 vs 现实不均态（仅最近 30% 摘录已编译）。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import {
  buildMemoryNoteId,
  type MemoryNoteRecord
} from '@/infrastructure/indexeddb/memory-notes-types'

import {
  CAPACITY_EMBEDDING_DIM,
  CAPACITY_EMBEDDING_MODEL,
  CAPACITY_NOW_ISO,
  CAPACITY_OWNER_ID,
  CAPACITY_SEED,
  CAPACITY_UNEVEN_PROPOSITION_RECENT_SHARE,
  type CapacityPropositionMode
} from './constants'
import type { CapacityCorpus } from './corpus-generate'
import { capacityItemEmbedding } from './embeddings'
import { sha256Hex } from './hash'
import { capacityRng } from './prng'
import { clusterById } from './topic-clusters'

export type CapacityPropositionBundle = {
  mode: CapacityPropositionMode
  notes: MemoryNoteRecord[]
  hash: string
  /** 已编译摘录占比（相对全部摘录） */
  excerptCoverage: number
}

function templateProposition(
  item: MemoryItem,
  clusterId: string,
  index: number
): { text: string; quote: string; topicAnchor: string[] } {
  const cluster = clusterById(clusterId)
  const title = item.clues.title ?? cluster.enLabel
  const quote =
    item.type === 'text_excerpt' ? item.payload.selectedText.slice(0, 180) : title.slice(0, 180)
  return {
    text: `Proposition: ${cluster.enLabel} / ${cluster.zhLabel} — ${title} (#${index})`,
    quote: quote.length > 0 ? quote : title,
    topicAnchor: [cluster.enLabel, ...cluster.enTokens.slice(0, 2)]
  }
}

/**
 * 按模式从语料派生命题。
 * - full：每条条目 1 条命题
 * - uneven：仅按 updatedAt 最近 30% 的摘录编译；书签不编
 */
export function generateCapacityPropositions(input: {
  corpus: CapacityCorpus
  mode: CapacityPropositionMode
  seed?: number
  skipEmbeddings?: boolean
}): CapacityPropositionBundle {
  const seed = input.seed ?? CAPACITY_SEED
  const rng = capacityRng(seed, 'props', input.mode, input.corpus.ladderId)
  const hiddenById = new Map(input.corpus.hidden.map(h => [h.itemId, h]))
  const excerpts = input.corpus.items
    .filter(it => it.type === 'text_excerpt')
    .slice()
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))

  let sources: MemoryItem[]
  if (input.mode === 'full') {
    sources = [...input.corpus.items]
  } else {
    const take = Math.max(1, Math.floor(excerpts.length * CAPACITY_UNEVEN_PROPOSITION_RECENT_SHARE))
    sources = excerpts.slice(0, take)
  }

  const notes: MemoryNoteRecord[] = []
  for (let i = 0; i < sources.length; i += 1) {
    const item = sources[i]!
    const meta = hiddenById.get(item.id)
    if (!meta) continue
    const tpl = templateProposition(item, meta.clusterId, i)
    const noteId = buildMemoryNoteId({
      ownerId: CAPACITY_OWNER_ID,
      sourceMemoryItemId: item.id,
      propositionIndex: 0
    })
    const embedding = input.skipEmbeddings
      ? undefined
      : capacityItemEmbedding(meta.clusterId, `prop-${rng.nextInt(3)}`)
    notes.push({
      id: noteId,
      ownerId: CAPACITY_OWNER_ID,
      sourceMemoryItemId: item.id,
      sourceType: item.type,
      text: tpl.text,
      sourceQuote: tpl.quote,
      topicAnchor: tpl.topicAnchor,
      ...(embedding
        ? {
            embedding,
            embeddingModel: CAPACITY_EMBEDDING_MODEL,
            embeddingDim: CAPACITY_EMBEDDING_DIM
          }
        : {}),
      dreamRunId: `cap-dream-${input.mode}`,
      version: 1,
      schemaVersion: 1,
      sourceUpdatedAt: item.updatedAt,
      createdAt: CAPACITY_NOW_ISO,
      updatedAt: CAPACITY_NOW_ISO
    })
  }

  const excerptIds = new Set(excerpts.map(e => e.id))
  const compiledExcerpts = new Set(
    notes.filter(n => excerptIds.has(n.sourceMemoryItemId)).map(n => n.sourceMemoryItemId)
  )
  const excerptCoverage = excerpts.length === 0 ? 0 : compiledExcerpts.size / excerpts.length

  const hash = sha256Hex(
    notes.map(
      n => `${n.id}|${n.sourceMemoryItemId}|${n.text}|${n.sourceQuote}|${n.topicAnchor.join(',')}`
    )
  )

  return { mode: input.mode, notes, hash, excerptCoverage }
}
