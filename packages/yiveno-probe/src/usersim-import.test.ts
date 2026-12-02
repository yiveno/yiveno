/**
 * user-sim 可见包纯校验单测。
 */

import { describe, expect, it } from 'vitest'

import { normalizeUserSimVisibleItems } from './usersim-import'

const BASE_BOOKMARK = {
  id: '11111111-1111-4111-8111-111111111101',
  ownerId: '00000000-0000-4000-8000-000000000001',
  sourceLocalProfileId: '00000000-0000-4000-8000-000000000002',
  type: 'bookmark' as const,
  payload: {
    url: 'https://example.com/a',
    title: 'Example A',
    domain: 'example.com',
    chromeCreatedAt: '2026-01-01T00:00:00.000Z',
    faviconUrl: 'https://example.com/favicon.ico',
    chromeBookmarkId: 'should-strip'
  },
  clues: {
    title: 'Example A',
    keywords: ['alpha'],
    entities: [],
    tags: ['bookmark'],
    openCount: 2,
    settledCount: 0,
    dismissCount: 0,
    embedding: [0.1, 0.2, 0.3],
    embeddingModel: 'user-sim-fake',
    embeddingDim: 3,
    secretProbeField: 'must-strip'
  },
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-02T00:00:00.000Z',
  deletedAt: null,
  extraTopLevel: true
}

describe('normalizeUserSimVisibleItems', () => {
  it('合法包白名单重建（多余字段被剥离）', () => {
    const result = normalizeUserSimVisibleItems([BASE_BOOKMARK])
    expect(result.skippedDeleted).toBe(0)
    expect(result.items).toHaveLength(1)
    const item = result.items[0]!
    expect(item).toEqual({
      id: BASE_BOOKMARK.id,
      type: 'bookmark',
      payload: {
        url: 'https://example.com/a',
        title: 'Example A',
        domain: 'example.com',
        chromeCreatedAt: '2026-01-01T00:00:00.000Z'
      },
      clues: {
        title: 'Example A',
        keywords: ['alpha'],
        entities: [],
        tags: ['bookmark'],
        openCount: 2,
        settledCount: 0,
        dismissCount: 0,
        embedding: [0.1, 0.2, 0.3],
        embeddingModel: 'user-sim-fake',
        embeddingDim: 3
      },
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z'
    })
    expect(item).not.toHaveProperty('ownerId')
    expect(item).not.toHaveProperty('extraTopLevel')
    expect(item.payload).not.toHaveProperty('faviconUrl')
    expect(item.payload).not.toHaveProperty('chromeBookmarkId')
    expect(item.clues).not.toHaveProperty('secretProbeField')
  })

  it('ground-truth 形态输入整批拒绝', () => {
    expect(() =>
      normalizeUserSimVisibleItems({
        queries: [],
        itemTopics: {},
        memoryItems: [BASE_BOOKMARK]
      })
    ).toThrow(/ground-truth|queries/)
  })

  it('原 id 重复整批拒绝', () => {
    expect(() =>
      normalizeUserSimVisibleItems([
        BASE_BOOKMARK,
        {
          ...BASE_BOOKMARK,
          payload: { ...BASE_BOOKMARK.payload, url: 'https://example.com/b', title: 'B' }
        }
      ])
    ).toThrow(/原 id 重复/)
  })

  it('deletedAt 非空条目跳过计数', () => {
    const result = normalizeUserSimVisibleItems([
      BASE_BOOKMARK,
      {
        ...BASE_BOOKMARK,
        id: '11111111-1111-4111-8111-111111111199',
        deletedAt: '2026-02-01T00:00:00.000Z',
        payload: { ...BASE_BOOKMARK.payload, url: 'https://example.com/gone', title: 'Gone' }
      }
    ])
    expect(result.skippedDeleted).toBe(1)
    expect(result.items).toHaveLength(1)
    expect(result.items[0]!.id).toBe(BASE_BOOKMARK.id)
  })
})
