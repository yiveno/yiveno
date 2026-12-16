import { describe, expect, it } from 'vitest'

import {
  BOOKMARK_NOTE_CLIENT_MAX,
  BookmarkNoteAnnotationSchema,
  BookmarkNoteLimitError,
  buildBookmarkNoteAnnotationId,
  isBookmarkNoteTombstone,
  pickBookmarkNoteBackfillCandidate,
  pickBookmarkNoteLwwWinner
} from '@/core/memory/bookmark-note-annotation'

const OWNER = '33333333-3333-4333-8333-333333333333'

describe('bookmark-note-annotation', () => {
  it('复合主键稳定', () => {
    expect(buildBookmarkNoteAnnotationId(OWNER, 'https://a.example/x')).toBe(
      `${OWNER}\0https://a.example/x`
    )
  })

  it('存活须非空 note；墓碑可空', () => {
    expect(() =>
      BookmarkNoteAnnotationSchema.parse({
        id: buildBookmarkNoteAnnotationId(OWNER, 'k'),
        ownerId: OWNER,
        urlKey: 'k',
        url: 'https://a.example/',
        note: '',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z'
      })
    ).toThrow()

    const tomb = BookmarkNoteAnnotationSchema.parse({
      id: buildBookmarkNoteAnnotationId(OWNER, 'k'),
      ownerId: OWNER,
      urlKey: 'k',
      url: 'https://a.example/',
      note: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
      deletedAt: '2026-01-02T00:00:00.000Z'
    })
    expect(isBookmarkNoteTombstone(tomb)).toBe(true)
  })

  it('LWW：较新胜；相等 remote 胜', () => {
    const local = { updatedAt: '2026-02-01T00:00:00.000Z', side: 'local' }
    const older = { updatedAt: '2026-01-01T00:00:00.000Z', side: 'remote' }
    const equal = { updatedAt: '2026-02-01T00:00:00.000Z', side: 'remote' }
    expect(pickBookmarkNoteLwwWinner(local, older).localWins).toBe(true)
    expect(pickBookmarkNoteLwwWinner(local, equal).localWins).toBe(false)
    expect(pickBookmarkNoteLwwWinner(local, equal).winner.side).toBe('remote')
  })

  it('回填冲突：较新；相等取较长 note', () => {
    expect(
      pickBookmarkNoteBackfillCandidate(
        { note: 'aa', updatedAt: '2026-02-01T00:00:00.000Z' },
        { note: 'bbb', updatedAt: '2026-01-01T00:00:00.000Z' }
      ).note
    ).toBe('aa')
    expect(
      pickBookmarkNoteBackfillCandidate(
        { note: 'aa', updatedAt: '2026-01-01T00:00:00.000Z' },
        { note: 'bbb', updatedAt: '2026-01-01T00:00:00.000Z' }
      ).note
    ).toBe('bbb')
  })

  it('BookmarkNoteLimitError 错误码', () => {
    const err = new BookmarkNoteLimitError()
    expect(err.errorCode).toBe('BOOKMARK_NOTE_TOO_LONG')
    expect(BOOKMARK_NOTE_CLIENT_MAX).toBe(5000)
  })
})
