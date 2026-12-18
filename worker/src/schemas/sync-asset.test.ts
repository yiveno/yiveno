/**
 * asset schema：墓碑可空正文；存活行须非空；超限不截断。
 */

import { describe, expect, test } from 'bun:test'

import {
  BOOKMARK_NOTE_ASSET_NOTE_MAX,
  BookmarkNoteAssetSchema,
  NoteEntryAssetSchema,
  USER_PREFERENCE_ASSET_TEXT_MAX,
  UserPreferenceAssetSchema
} from './sync-asset'

const OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const NOW = '2026-12-16T00:00:00.000Z'

describe('UserPreferenceAssetSchema', () => {
  test('存活行 text 非空通过', () => {
    const parsed = UserPreferenceAssetSchema.safeParse({
      id: ID,
      ownerId: OWNER,
      text: 'I like concise notes',
      source: 'manual',
      createdAt: NOW,
      updatedAt: NOW
    })
    expect(parsed.success).toBe(true)
  })

  test('墓碑 text 可空', () => {
    const parsed = UserPreferenceAssetSchema.safeParse({
      id: ID,
      ownerId: OWNER,
      text: null,
      source: 'manual',
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: NOW
    })
    expect(parsed.success).toBe(true)
  })

  test('存活行 text 空串拒绝', () => {
    const parsed = UserPreferenceAssetSchema.safeParse({
      id: ID,
      ownerId: OWNER,
      text: '',
      source: 'manual',
      createdAt: NOW,
      updatedAt: NOW
    })
    expect(parsed.success).toBe(false)
  })

  test('text 超 20000 拒绝（不截断）', () => {
    const parsed = UserPreferenceAssetSchema.safeParse({
      id: ID,
      ownerId: OWNER,
      text: 'x'.repeat(USER_PREFERENCE_ASSET_TEXT_MAX + 1),
      source: 'manual',
      createdAt: NOW,
      updatedAt: NOW
    })
    expect(parsed.success).toBe(false)
  })
})

describe('BookmarkNoteAssetSchema', () => {
  test('墓碑 note 可空', () => {
    const parsed = BookmarkNoteAssetSchema.safeParse({
      ownerId: OWNER,
      urlKey: 'https://example.com/a',
      url: 'https://example.com/a',
      note: null,
      createdAt: NOW,
      updatedAt: NOW,
      deletedAt: NOW
    })
    expect(parsed.success).toBe(true)
  })

  test('存活行 note 空拒绝', () => {
    const parsed = BookmarkNoteAssetSchema.safeParse({
      ownerId: OWNER,
      urlKey: 'https://example.com/a',
      url: 'https://example.com/a',
      note: '',
      createdAt: NOW,
      updatedAt: NOW
    })
    expect(parsed.success).toBe(false)
  })

  test('note 超服务端上限拒绝', () => {
    const parsed = BookmarkNoteAssetSchema.safeParse({
      ownerId: OWNER,
      urlKey: 'https://example.com/a',
      url: 'https://example.com/a',
      note: 'n'.repeat(BOOKMARK_NOTE_ASSET_NOTE_MAX + 1),
      createdAt: NOW,
      updatedAt: NOW
    })
    expect(parsed.success).toBe(false)
  })
})

describe('NoteEntryAssetSchema', () => {
  const ITEM = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'

  test('接受定长哈希前缀 id（摘录 / 书签 / 合成三类）', () => {
    const ids = [`nle_${'a'.repeat(64)}`, `nlb_${'b'.repeat(64)}`, `nls_${'c'.repeat(64)}`]
    for (const id of ids) {
      const parsed = NoteEntryAssetSchema.safeParse({
        id,
        ownerId: OWNER,
        anchorKind: 'memory_item',
        memoryItemId: ITEM,
        urlKey: null,
        url: null,
        body: 'ok',
        createdAt: NOW,
        updatedAt: NOW,
        deletedAt: null,
        origin: 'legacy_excerpt_migration'
      })
      expect(parsed.success).toBe(true)
    }
  })

  test('拒绝超 512 的 id', () => {
    expect(
      NoteEntryAssetSchema.safeParse({
        id: 'x'.repeat(513),
        ownerId: OWNER,
        anchorKind: 'memory_item',
        memoryItemId: ITEM,
        urlKey: null,
        url: null,
        body: 'ok',
        createdAt: NOW,
        updatedAt: NOW,
        origin: 'user_detail'
      }).success
    ).toBe(false)
  })
})
