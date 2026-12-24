/**
 * DEV embedding 快照纯函数：live 过滤、向量原样、分计、只读。
 */

import { describe, expect, it } from 'vitest'

import {
  assembleDevEmbeddingSnapshot,
  DEV_EMBEDDING_SNAPSHOT_SCHEMA,
  devEmbeddingSnapshotFilename,
  isLiveMemoryItem,
  memoryItemHasEmbedding
} from '@/infrastructure/debug/probe/assemble-dev-embedding-snapshot'
import type { MemoryItem } from '@/core/memory/memory-item'

function baseClues(
  embedding?: number[],
  extras?: Partial<MemoryItem['clues']>
): MemoryItem['clues'] {
  return {
    keywords: [],
    entities: [],
    tags: [],
    openCount: 0,
    settledCount: 0,
    dismissCount: 0,
    ...(embedding != null
      ? {
          embedding,
          embeddingModel: '@cf/baai/bge-m3',
          embeddingDim: embedding.length,
          embeddingTextVersion: 1
        }
      : {}),
    ...extras
  }
}

function bookmark(id: string, opts?: { deletedAt?: string; embedding?: number[] }): MemoryItem {
  return {
    id,
    ownerId: 'owner-1',
    sourceLocalProfileId: 'profile-1',
    type: 'bookmark',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...(opts?.deletedAt != null ? { deletedAt: opts.deletedAt } : {}),
    payload: {
      title: `B-${id}`,
      url: `https://example.com/${id}`,
      domain: 'example.com'
    },
    clues: baseClues(opts?.embedding)
  }
}

function excerpt(id: string, opts?: { deletedAt?: string; embedding?: number[] }): MemoryItem {
  return {
    id,
    ownerId: 'owner-1',
    sourceLocalProfileId: 'profile-1',
    type: 'text_excerpt',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...(opts?.deletedAt != null ? { deletedAt: opts.deletedAt } : {}),
    payload: {
      selectedText: 'hello',
      pageTitle: `E-${id}`,
      sourceUrl: `https://example.com/e/${id}`,
      domain: 'example.com'
    },
    clues: baseClues(opts?.embedding)
  }
}

describe('assembleDevEmbeddingSnapshot', () => {
  it('schema / exportedAt / ownerId 定版', () => {
    const snap = assembleDevEmbeddingSnapshot({
      ownerId: 'owner-1',
      items: [],
      exportedAt: '2026-12-22T03:00:00.000Z'
    })
    expect(snap.schema).toBe(DEV_EMBEDDING_SNAPSHOT_SCHEMA)
    expect(snap.exportedAt).toBe('2026-12-22T03:00:00.000Z')
    expect(snap.ownerId).toBe('owner-1')
    expect(snap.items).toEqual([])
  })

  it('只保留 live（deletedAt == null）；软删不进 items', () => {
    const liveBm = bookmark('b1', { embedding: [0.1, 0.2] })
    const deadEx = excerpt('e-dead', {
      deletedAt: '2026-12-20T00:00:00.000Z',
      embedding: [1, 2, 3]
    })
    const snap = assembleDevEmbeddingSnapshot({
      ownerId: 'owner-1',
      items: [liveBm, deadEx],
      exportedAt: '2026-12-22T03:00:00.000Z'
    })
    expect(snap.items.map(i => i.id)).toEqual(['b1'])
    expect(snap.counts.total).toBe(1)
    expect(isLiveMemoryItem(deadEx)).toBe(false)
  })

  it('embedding 数组 / model / textVersion 原样保留（同引用）', () => {
    const vec = [0.11, 0.22, 0.33]
    const item = excerpt('e1', { embedding: vec })
    const snap = assembleDevEmbeddingSnapshot({
      ownerId: 'owner-1',
      items: [item],
      exportedAt: '2026-12-22T03:00:00.000Z'
    })
    const out = snap.items[0]
    expect(out).toBeDefined()
    expect(out!.clues.embedding).toBe(vec)
    expect(out!.clues.embeddingModel).toBe('@cf/baai/bge-m3')
    expect(out!.clues.embeddingTextVersion).toBe(1)
    expect(out!.clues.embeddingDim).toBe(3)
  })

  it('缺向量原样保留并计入 missingEmbedding', () => {
    const withVec = bookmark('b1', { embedding: [1] })
    const emptyArr = bookmark('b2', { embedding: [] })
    const noField = excerpt('e1')
    expect(memoryItemHasEmbedding(withVec)).toBe(true)
    expect(memoryItemHasEmbedding(emptyArr)).toBe(false)
    expect(memoryItemHasEmbedding(noField)).toBe(false)
    const snap = assembleDevEmbeddingSnapshot({
      ownerId: 'owner-1',
      items: [withVec, emptyArr, noField],
      exportedAt: '2026-12-22T03:00:00.000Z'
    })
    expect(snap.counts.missingEmbedding).toBe(2)
    expect(snap.items).toHaveLength(3)
    expect(snap.items.find(i => i.id === 'b2')?.clues.embedding).toEqual([])
    expect(snap.items.find(i => i.id === 'e1')?.clues.embedding).toBeUndefined()
  })

  it('书签 / 摘录分计', () => {
    const snap = assembleDevEmbeddingSnapshot({
      ownerId: 'owner-1',
      items: [
        bookmark('b1', { embedding: [1] }),
        bookmark('b2'),
        excerpt('e1', { embedding: [2] }),
        excerpt('e2')
      ],
      exportedAt: '2026-12-22T03:00:00.000Z'
    })
    expect(snap.counts).toEqual({
      total: 4,
      bookmarks: 2,
      excerpts: 2,
      missingEmbedding: 2
    })
  })

  it('只读：不改入参数组与条目字段', () => {
    const vec = [9, 8, 7]
    const items: MemoryItem[] = [
      bookmark('b1', { embedding: vec }),
      excerpt('e-dead', { deletedAt: '2026-12-01T00:00:00.000Z', embedding: [1] })
    ]
    const before = structuredClone(items)
    const snap = assembleDevEmbeddingSnapshot({
      ownerId: 'owner-1',
      items,
      exportedAt: '2026-12-22T03:00:00.000Z'
    })
    expect(items).toEqual(before)
    expect(items[0]!.clues.embedding).toBe(vec)
    expect(snap.items).toHaveLength(1)
    // 入参数组长度不变（软删仍在入参）
    expect(items).toHaveLength(2)
  })
})

describe('devEmbeddingSnapshotFilename', () => {
  it('含日期时间戳与固定前缀', () => {
    // 本地日历分量，避免 ISO 字符串时区漂移
    const name = devEmbeddingSnapshotFilename(new Date(2026, 11, 22, 15, 4, 5))
    expect(name).toBe('yiveno-dev-embedding-snapshot-20261222-150405.json')
  })
})
