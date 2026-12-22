import { describe, expect, it } from 'vitest'

import { computeNextPushedAtFromContinuousPrefix } from '@/core/memory/compute-next-pushed-at'
import type { MemoryItem } from '@/core/memory/memory-item'

const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

function excerpt(id: string, updatedAt: string): MemoryItem {
  return {
    id,
    ownerId: owner,
    sourceLocalProfileId: owner,
    type: 'text_excerpt',
    payload: {
      selectedText: 'x',
      sourceUrl: 'https://example.com/p',
      pageTitle: 't',
      domain: 'example.com'
    },
    clues: {
      keywords: [],
      entities: [],
      tags: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt
  }
}

describe('computeNextPushedAtFromContinuousPrefix', () => {
  const now = '2026-06-01T12:00:00.000Z'
  const a = excerpt('11111111-1111-4111-8111-111111111111', '2026-02-01T01:00:00.000Z')
  const b = excerpt('22222222-2222-4222-8222-222222222222', '2026-02-01T02:00:00.000Z')
  const c = excerpt('33333333-3333-4333-8333-333333333333', '2026-02-01T03:00:00.000Z')

  it('零成功且无旧水位 → undefined（不落墙钟）', () => {
    expect(
      computeNextPushedAtFromContinuousPrefix({
        toPushOrdered: [a, b],
        pushedItems: [],
        isolatedIds: new Set(),
        previous: undefined,
        nowIso: now
      })
    ).toBeUndefined()
  })

  it('前缀成功、后缀失败 → 水位停在前缀末，不越过失败项', () => {
    expect(
      computeNextPushedAtFromContinuousPrefix({
        toPushOrdered: [a, b, c],
        pushedItems: [a, c],
        isolatedIds: new Set(),
        previous: undefined,
        nowIso: now
      })
    ).toBe(a.updatedAt)
  })

  it('死信在中间不挡；水位取连续成功（含跳过死后的成功）末项', () => {
    expect(
      computeNextPushedAtFromContinuousPrefix({
        toPushOrdered: [a, b, c],
        pushedItems: [a, c],
        isolatedIds: new Set([b.id]),
        previous: undefined,
        nowIso: now
      })
    ).toBe(c.updatedAt)
  })

  it('有旧水位且本轮零成功 → 保持旧水位', () => {
    expect(
      computeNextPushedAtFromContinuousPrefix({
        toPushOrdered: [a],
        pushedItems: [],
        isolatedIds: new Set(),
        previous: '2026-01-15T00:00:00.000Z',
        nowIso: now
      })
    ).toBe('2026-01-15T00:00:00.000Z')
  })
})
