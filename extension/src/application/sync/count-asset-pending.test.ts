/**
 * asset pending 计数口径：无水位存活全计、有水位严格大于、blocked 偏好不得已同步。
 */

import { describe, expect, it } from 'vitest'

import {
  countPendingBookmarkNotes,
  countPendingNoteEntries,
  countPendingPreference
} from '@/application/sync/count-asset-pending'
import type { BookmarkNoteAnnotation } from '@/core/memory/bookmark-note-annotation'
import type { NoteEntry } from '@/core/memory/note-entry'
import type { UserPreferenceRecord } from '@/core/preferences/user-preference'

const OWNER = '22222222-2222-4222-8222-222222222222'

function pref(updatedAt: string, deletedAt?: string): UserPreferenceRecord {
  return {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    ownerId: OWNER,
    kind: 'statement',
    text: deletedAt ? '' : 'prefer dark',
    source: 'manual',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt,
    ...(deletedAt ? { deletedAt } : {})
  }
}

function note(
  updatedAt: string,
  deletedAt?: string,
  opts?: { backfillPendingPush?: boolean; urlKey?: string }
): BookmarkNoteAnnotation {
  return {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    ownerId: OWNER,
    urlKey: opts?.urlKey ?? 'https://example.com/a',
    url: opts?.urlKey ?? 'https://example.com/a',
    note: deletedAt ? null : 'n',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt,
    ...(deletedAt ? { deletedAt } : {}),
    ...(opts?.backfillPendingPush === true ? { backfillPendingPush: true } : {})
  }
}

describe('countPendingPreference', () => {
  it('无水位：存活计 1、墓碑计 0', () => {
    expect(
      countPendingPreference({
        row: pref('2026-02-01T00:00:00.000Z'),
        assetLastPushedAt: null,
        blocked: false
      })
    ).toBe(1)
    expect(
      countPendingPreference({
        row: pref('2026-02-01T00:00:00.000Z', '2026-02-01T00:00:00.000Z'),
        assetLastPushedAt: null,
        blocked: false
      })
    ).toBe(0)
  })

  it('有水位：严格大于才计；相等不计；墓碑过水位计', () => {
    const wm = '2026-02-01T00:00:00.000Z'
    expect(
      countPendingPreference({
        row: pref('2026-02-01T00:00:00.000Z'),
        assetLastPushedAt: wm,
        blocked: false
      })
    ).toBe(0)
    expect(
      countPendingPreference({
        row: pref('2026-02-02T00:00:00.000Z'),
        assetLastPushedAt: wm,
        blocked: false
      })
    ).toBe(1)
    expect(
      countPendingPreference({
        row: pref('2026-02-02T00:00:00.000Z', '2026-02-02T00:00:00.000Z'),
        assetLastPushedAt: wm,
        blocked: false
      })
    ).toBe(1)
  })

  it('blocked=true：未过水位的存活偏好仍计 1', () => {
    expect(
      countPendingPreference({
        row: pref('2026-01-01T00:00:00.000Z'),
        assetLastPushedAt: '2026-02-01T00:00:00.000Z',
        blocked: true
      })
    ).toBe(1)
  })
})

describe('countPendingBookmarkNotes', () => {
  it('无水位：存活全计、墓碑不计', () => {
    expect(
      countPendingBookmarkNotes({
        rows: [
          note('2026-01-01T00:00:00.000Z'),
          note('2026-01-02T00:00:00.000Z', '2026-01-02T00:00:00.000Z')
        ],
        assetLastPushedAt: undefined
      })
    ).toBe(1)
  })

  it('有水位：严格大于才计（含墓碑）', () => {
    const wm = '2026-02-01T00:00:00.000Z'
    expect(
      countPendingBookmarkNotes({
        rows: [
          note('2026-02-01T00:00:00.000Z'),
          note('2026-02-02T00:00:00.000Z'),
          note('2026-02-03T00:00:00.000Z', '2026-02-03T00:00:00.000Z')
        ],
        assetLastPushedAt: wm
      })
    ).toBe(2)
  })

  it('有水位：backfillPendingPush 存活行即使 updatedAt≤水位也计；同行走水位不双计', () => {
    const wm = '2026-06-01T00:00:00.000Z'
    expect(
      countPendingBookmarkNotes({
        rows: [note('2026-03-01T00:00:00.000Z', undefined, { backfillPendingPush: true })],
        assetLastPushedAt: wm
      })
    ).toBe(1)
    expect(
      countPendingBookmarkNotes({
        rows: [
          note('2026-07-01T00:00:00.000Z', undefined, {
            backfillPendingPush: true,
            urlKey: 'https://example.com/newer'
          })
        ],
        assetLastPushedAt: wm
      })
    ).toBe(1)
    expect(
      countPendingBookmarkNotes({
        rows: [note('2026-03-01T00:00:00.000Z')],
        assetLastPushedAt: wm
      })
    ).toBe(0)
  })

  it('有水位：墓碑带标记不计（仅靠严格大于）', () => {
    const wm = '2026-06-01T00:00:00.000Z'
    expect(
      countPendingBookmarkNotes({
        rows: [
          note('2026-03-01T00:00:00.000Z', '2026-03-01T00:00:00.000Z', {
            backfillPendingPush: true
          })
        ],
        assetLastPushedAt: wm
      })
    ).toBe(0)
  })
})

function entry(
  updatedAt: string,
  deletedAt?: string,
  opts?: { backfillPendingPush?: boolean }
): NoteEntry {
  return {
    id: 'nle_pending_test',
    ownerId: OWNER,
    anchorKind: 'memory_item',
    memoryItemId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    urlKey: null,
    url: null,
    body: deletedAt ? null : 'timeline note',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt,
    deletedAt: deletedAt ?? null,
    origin: 'user_detail',
    ...(opts?.backfillPendingPush === true ? { backfillPendingPush: true } : {})
  }
}

describe('countPendingNoteEntries', () => {
  it('无水位：存活全计、墓碑不计', () => {
    expect(
      countPendingNoteEntries({
        rows: [
          entry('2026-01-01T00:00:00.000Z'),
          entry('2026-01-02T00:00:00.000Z', '2026-01-02T00:00:00.000Z')
        ],
        assetLastPushedAt: undefined
      })
    ).toBe(1)
  })

  it('有水位：严格大于或存活 backfillPendingPush', () => {
    const wm = '2026-06-01T00:00:00.000Z'
    expect(
      countPendingNoteEntries({
        rows: [
          entry('2026-03-01T00:00:00.000Z'),
          entry('2026-07-01T00:00:00.000Z'),
          entry('2026-03-01T00:00:00.000Z', undefined, { backfillPendingPush: true })
        ],
        assetLastPushedAt: wm
      })
    ).toBe(2)
  })
})
