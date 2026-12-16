/**
 * 未回填 clues.note 只读合成：软删跳过、墓碑/已回填不重计。
 */

import { describe, expect, it } from 'vitest'

import { synthesizeUnbackfilledBookmarkNotes } from '@/application/sync/synthesize-unbackfilled-bookmark-notes'
import type { MemoryItem } from '@/core/memory/memory-item'

const OWNER = '22222222-2222-4222-8222-222222222222'

function bookmarkItem(input: {
  url: string
  note: string
  updatedAt: string
  deletedAt?: string | null
}): MemoryItem {
  return {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    ownerId: OWNER,
    sourceLocalProfileId: OWNER,
    type: 'bookmark',
    payload: {
      title: 't',
      url: input.url,
      domain: 'example.com',
      chromeBookmarkId: '1'
    },
    clues: {
      keywords: [],
      entities: [],
      tags: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0,
      note: input.note
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: input.updatedAt,
    deletedAt: input.deletedAt ?? null
  }
}

describe('synthesizeUnbackfilledBookmarkNotes', () => {
  it('clues.note 有值且无既有 annotation → 合成一行', () => {
    const rows = synthesizeUnbackfilledBookmarkNotes({
      ownerId: OWNER,
      existingUrlKeys: new Set(),
      items: [
        bookmarkItem({
          url: 'https://example.com/a',
          note: '  hello  ',
          updatedAt: '2026-03-01T00:00:00.000Z'
        })
      ]
    })
    expect(rows).toHaveLength(1)
    expect(rows[0]?.note).toBe('hello')
    expect(rows[0]?.urlKey).toBe('https://example.com/a')
    expect(rows[0]?.updatedAt).toBe('2026-03-01T00:00:00.000Z')
    expect(rows[0]?.deletedAt).toBeNull()
  })

  it('同 urlKey 已有墓碑/已回填行 → 不重计不复活', () => {
    const urlKey = 'https://example.com/a'
    expect(
      synthesizeUnbackfilledBookmarkNotes({
        ownerId: OWNER,
        existingUrlKeys: new Set([urlKey]),
        items: [
          bookmarkItem({
            url: urlKey,
            note: 'should-skip',
            updatedAt: '2026-04-01T00:00:00.000Z'
          })
        ]
      })
    ).toEqual([])
  })

  it('软删书签的 clues.note 不合成', () => {
    expect(
      synthesizeUnbackfilledBookmarkNotes({
        ownerId: OWNER,
        existingUrlKeys: new Set(),
        items: [
          bookmarkItem({
            url: 'https://example.com/soft',
            note: 'gone',
            updatedAt: '2026-03-01T00:00:00.000Z',
            deletedAt: '2026-03-02T00:00:00.000Z'
          })
        ]
      })
    ).toEqual([])
  })

  it('同 urlKey 多书签：更新优先、同毫秒较长优先', () => {
    const url = 'https://example.com/dup'
    const newerWins = synthesizeUnbackfilledBookmarkNotes({
      ownerId: OWNER,
      existingUrlKeys: new Set(),
      items: [
        bookmarkItem({
          url,
          note: 'older-short',
          updatedAt: '2026-01-01T00:00:00.000Z'
        }),
        {
          ...bookmarkItem({
            url,
            note: 'newer-text',
            updatedAt: '2026-02-01T00:00:00.000Z'
          }),
          id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
        }
      ]
    })
    expect(newerWins).toHaveLength(1)
    expect(newerWins[0]?.note).toBe('newer-text')
    expect(newerWins[0]?.updatedAt).toBe('2026-02-01T00:00:00.000Z')

    const longerWins = synthesizeUnbackfilledBookmarkNotes({
      ownerId: OWNER,
      existingUrlKeys: new Set(),
      items: [
        bookmarkItem({
          url,
          note: 'aa',
          updatedAt: '2026-03-01T00:00:00.000Z'
        }),
        {
          ...bookmarkItem({
            url,
            note: 'bbb',
            updatedAt: '2026-03-01T00:00:00.000Z'
          }),
          id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
        }
      ]
    })
    expect(longerWins).toHaveLength(1)
    expect(longerWins[0]?.note).toBe('bbb')
  })
})
