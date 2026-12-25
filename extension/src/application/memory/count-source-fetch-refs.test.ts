import { describe, expect, it } from 'vitest'

import {
  countDueSourceFetchRefs,
  countSourceFetchQueueRemaining
} from '@/application/memory/count-source-fetch-refs'

describe('count-source-fetch-refs', () => {
  const NOW = '2026-12-26T10:00:00.000Z'

  it('剩余：pending + fetching；软删不计', () => {
    expect(
      countSourceFetchQueueRemaining([
        { status: 'pending', deletedAt: null },
        { status: 'fetching', deletedAt: null },
        { status: 'failed', deletedAt: null },
        { status: 'pending', deletedAt: NOW }
      ])
    ).toBe(2)
  })

  it('到期认领：fetching 全计；pending 仅 nextRetryAt 空或已到期', () => {
    expect(
      countDueSourceFetchRefs(
        [
          { status: 'fetching', deletedAt: null },
          { status: 'pending', deletedAt: null, nextRetryAt: null },
          {
            status: 'pending',
            deletedAt: null,
            nextRetryAt: '2026-12-26T09:00:00.000Z'
          },
          {
            status: 'pending',
            deletedAt: null,
            nextRetryAt: '2026-12-26T11:00:00.000Z'
          }
        ],
        NOW
      )
    ).toBe(3)
  })
})
