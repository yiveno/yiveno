/**
 * 存储体积：理论估算 vs 实测（JSON 序列化字节）。
 * 分项：条目本体、向量、命题、posting（按 token 估算）。
 */

import type { MemoryItem } from '@/core/memory/memory-item'
import type { MemoryNoteRecord } from '@/core/dreaming/memory-notes-types'
import { collectFilterIndexFields, normalizeRecallText } from '@/core/recall/keyword-filter'

import { CAPACITY_EMBEDDING_DIM } from './constants'

export type CapacityStorageFootprint = {
  itemBodyBytes: number
  embeddingBytes: number
  propositionBytes: number
  postingBytesEstimate: number
  totalMeasuredBytes: number
  theory: {
    embeddingBytes: number
    note: string
  }
}

function byteLen(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length
}

function stripEmbedding(item: MemoryItem): MemoryItem {
  const clues = { ...item.clues }
  delete clues.embedding
  delete clues.embeddingModel
  delete clues.embeddingDim
  delete clues.embeddingTextVersion
  return { ...item, clues }
}

/** 粗估 posting：每 token 一条 posting 记录 ≈ 头 + id 列表。 */
function estimatePostingBytes(items: readonly MemoryItem[]): number {
  const tokenToIds = new Map<string, string[]>()
  for (const item of items) {
    const fields = collectFilterIndexFields(item)
    const blob = normalizeRecallText(fields.map(f => f.text).join(' '))
    const tokens = blob.split(/\s+/).filter(t => t.length >= 2)
    const uniq = new Set(tokens.slice(0, 64))
    for (const tok of uniq) {
      const list = tokenToIds.get(tok) ?? []
      list.push(item.id)
      tokenToIds.set(tok, list)
    }
  }
  let bytes = 0
  for (const [tok, ids] of tokenToIds) {
    bytes += 24 + tok.length * 2 + ids.length * 40
  }
  return bytes
}

export function measureCapacityStorage(input: {
  items: readonly MemoryItem[]
  notes: readonly MemoryNoteRecord[]
}): CapacityStorageFootprint {
  let itemBodyBytes = 0
  let embeddingBytes = 0
  for (const item of input.items) {
    itemBodyBytes += byteLen(stripEmbedding(item))
    if (Array.isArray(item.clues.embedding)) {
      embeddingBytes += byteLen(item.clues.embedding)
    }
  }
  const propositionBytes = byteLen(input.notes)
  const postingBytesEstimate = estimatePostingBytes(input.items)
  const theoryEmb =
    input.items.filter(i => Array.isArray(i.clues.embedding)).length * CAPACITY_EMBEDDING_DIM * 8 // JS number ≈ float64

  return {
    itemBodyBytes,
    embeddingBytes,
    propositionBytes,
    postingBytesEstimate,
    totalMeasuredBytes: itemBodyBytes + embeddingBytes + propositionBytes + postingBytesEstimate,
    theory: {
      embeddingBytes: theoryEmb,
      note: '理论向量=条数×1024×8（number/float64）；实测为 JSON 数字数组，通常更大'
    }
  }
}
