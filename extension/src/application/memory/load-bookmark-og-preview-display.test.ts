import { describe, expect, it, vi, beforeEach } from 'vitest'

import { BOOKMARK_OG_MEDIA_REF_KEY } from '@/application/memory/build-bookmark-og-media-pending-ref'
import {
  loadBookmarkOgPreviewDisplaySnapshot,
  pickBookmarkOgPreviewEntry
} from '@/application/memory/load-bookmark-og-preview-display'

vi.mock('@/application/memory/load-excerpt-media-display', () => ({
  loadExcerptMediaDisplaySnapshot: vi.fn()
}))

import { loadExcerptMediaDisplaySnapshot } from '@/application/memory/load-excerpt-media-display'

const OWNER = '11111111-1111-4111-8111-111111111111'
const ITEM = '22222222-2222-4222-8222-222222222222'

describe('loadBookmarkOgPreviewDisplaySnapshot', () => {
  beforeEach(() => {
    vi.mocked(loadExcerptMediaDisplaySnapshot).mockReset()
  })

  it('pickBookmarkOgPreviewEntry 只取 bkog', () => {
    const picked = pickBookmarkOgPreviewEntry([
      {
        refId: 'a',
        refKey: 'mdxxx',
        sourceUrl: 'https://x/a.png',
        status: 'ready',
        failureCode: null,
        firstFrameOnly: false,
        width: 1,
        height: 1,
        objectUrl: 'blob:a'
      },
      {
        refId: 'b',
        refKey: BOOKMARK_OG_MEDIA_REF_KEY,
        sourceUrl: 'https://x/og.png',
        status: 'ready',
        failureCode: null,
        firstFrameOnly: false,
        width: 2,
        height: 2,
        objectUrl: 'blob:og'
      }
    ])
    expect(picked?.refKey).toBe(BOOKMARK_OG_MEDIA_REF_KEY)
    expect(picked?.objectUrl).toBe('blob:og')
  })

  it('无 bkog ready 时 objectUrl=null', async () => {
    vi.mocked(loadExcerptMediaDisplaySnapshot).mockResolvedValue({
      entries: [],
      revokeAll: vi.fn()
    })
    const snap = await loadBookmarkOgPreviewDisplaySnapshot(OWNER, ITEM)
    expect(snap.objectUrl).toBeNull()
    expect(snap.status).toBe('absent')
  })
})
