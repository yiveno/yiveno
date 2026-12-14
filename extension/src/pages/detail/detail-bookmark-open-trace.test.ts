import { describe, expect, it } from 'vitest'

import { buildDetailBookmarkOpenTraceLabel } from '@/pages/detail/detail-bookmark-open-trace'

describe('buildDetailBookmarkOpenTraceLabel', () => {
  const t = (key: string, substitutions?: string | string[]) => {
    const sub = Array.isArray(substitutions) ? substitutions : substitutions ? [substitutions] : []
    if (key === 'detail_bookmark_open_count') {
      return `Opened ${sub[0] ?? ''} times`
    }
    if (key === 'detail_bookmark_last_opened') {
      return `Last opened ${sub[0] ?? ''}`
    }
    return key
  }

  it('openCount=0 且无 lastOpenedAt → null', () => {
    expect(
      buildDetailBookmarkOpenTraceLabel({
        openCount: 0,
        lastOpenedAt: null,
        formatOpenedAt: () => 'Jun 1',
        t
      })
    ).toBeNull()
  })

  it('仅 openCount → 拼装次数文案', () => {
    expect(
      buildDetailBookmarkOpenTraceLabel({
        openCount: 3,
        lastOpenedAt: null,
        formatOpenedAt: () => 'Jun 1',
        t
      })
    ).toBe('Opened 3 times')
  })

  it('openCount + lastOpenedAt → 动态拼装', () => {
    expect(
      buildDetailBookmarkOpenTraceLabel({
        openCount: 2,
        lastOpenedAt: '2026-06-01T08:00:00.000Z',
        formatOpenedAt: () => 'Jun 1, 2026',
        t
      })
    ).toBe('Opened 2 times · Last opened Jun 1, 2026')
  })

  it('仅 lastOpenedAt → 只拼最近打开', () => {
    expect(
      buildDetailBookmarkOpenTraceLabel({
        openCount: 0,
        lastOpenedAt: '2026-06-01T08:00:00.000Z',
        formatOpenedAt: () => 'Jun 1, 2026',
        t
      })
    ).toBe('Last opened Jun 1, 2026')
  })
})
