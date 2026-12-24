/**
 * 语义根因 inspect 纯函数：embedding 有无 / dim / model / token 样例。
 */
import { describe, expect, it } from 'vitest'

import {
  buildSemanticRootCauseInspectFields,
  SEMANTIC_ROOT_CAUSE_TOKEN_SAMPLE_LIMIT
} from '@/infrastructure/debug/probe/inspect-memory-debug'
import type { MemoryItem } from '@/core/memory/memory-item'

const ownerId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const profileId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

function bookmark(input: {
  title: string
  embedding?: number[]
  embeddingDim?: number
  embeddingModel?: string
}): MemoryItem {
  return {
    id: '00000000-0000-4000-8000-000000000001',
    ownerId,
    sourceLocalProfileId: profileId,
    type: 'bookmark',
    payload: {
      title: input.title,
      url: 'https://example.com/x',
      domain: 'example.com'
    },
    clues: {
      title: input.title,
      keywords: [],
      entities: [],
      tags: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0,
      ...(input.embedding
        ? {
            embedding: input.embedding,
            ...(input.embeddingDim !== undefined ? { embeddingDim: input.embeddingDim } : {}),
            ...(input.embeddingModel !== undefined ? { embeddingModel: input.embeddingModel } : {})
          }
        : {})
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  }
}

describe('buildSemanticRootCauseInspectFields', () => {
  it('无 embedding：hasEmbedding=false，dim/model 明示未存储', () => {
    const fields = buildSemanticRootCauseInspectFields(bookmark({ title: '拍拍手' }), {
      dirty: false
    })
    expect(fields.hasEmbedding).toBe(false)
    expect(fields.embeddingDim).toBeNull()
    expect(fields.embeddingModel).toBeNull()
    expect(fields.indexDirty).toBe(false)
    expect(fields.tokenCount).toBeGreaterThan(0)
    expect(fields.tokenSample.length).toBeLessThanOrEqual(SEMANTIC_ROOT_CAUSE_TOKEN_SAMPLE_LIMIT)
  })

  it('有 embedding：渲染 dim / model；缺 model 字段则 null', () => {
    const withModel = buildSemanticRootCauseInspectFields(
      bookmark({
        title: 'thesis',
        embedding: [0.1, 0.2, 0.3],
        embeddingDim: 3,
        embeddingModel: '@cf/baai/bge-m3'
      }),
      { dirty: true }
    )
    expect(withModel.hasEmbedding).toBe(true)
    expect(withModel.embeddingDim).toBe(3)
    expect(withModel.embeddingModel).toBe('@cf/baai/bge-m3')
    expect(withModel.indexDirty).toBe(true)

    const noModel = buildSemanticRootCauseInspectFields(
      bookmark({ title: 'thesis', embedding: [0.1, 0.2] }),
      null
    )
    expect(noModel.hasEmbedding).toBe(true)
    expect(noModel.embeddingDim).toBe(2)
    expect(noModel.embeddingModel).toBeNull()
    expect(noModel.indexDirty).toBeNull()
  })
})
