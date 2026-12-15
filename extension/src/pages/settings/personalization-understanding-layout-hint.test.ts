/**
 * 了解卡布局提示：拓扑派生、同步读写、损坏容错。
 */
import { describe, expect, it } from 'vitest'

import { PortraitFactRecordSchema, type PortraitFactRecord } from '@/core/portrait/portrait-facts'
import {
  UNDERSTANDING_LAYOUT_HINT_KEY,
  UNDERSTANDING_LAYOUT_SKELETON_CONFIRMED_CAP,
  buildUnderstandingLayoutHint,
  readUnderstandingLayoutHint,
  writeUnderstandingLayoutHint,
  type UnderstandingLayoutHint
} from '@/pages/settings/personalization-understanding-layout-hint'

const OWNER = '11111111-1111-4111-8111-111111111111'
const NOW = '2026-12-11T00:00:00.000Z'
const NOW_MS = Date.parse(NOW)

function fact(
  partial: Pick<PortraitFactRecord, 'id' | 'value' | 'state' | 'sources' | 'credibility'> &
    Partial<Pick<PortraitFactRecord, 'validTo'>>
): PortraitFactRecord {
  return PortraitFactRecordSchema.parse({
    ownerId: OWNER,
    slot: 'contentTerm',
    inPortrait: partial.credibility >= 0.6,
    createdAt: NOW,
    updatedAt: NOW,
    validFrom: NOW,
    validTo: partial.validTo ?? null,
    learnedAt: NOW,
    lastDecayAt: null,
    ...partial
  })
}

function memoryStorage(initial: Record<string, string> = {}): Storage {
  const map = new Map<string, string>(Object.entries(initial))
  return {
    get length() {
      return map.size
    },
    clear() {
      map.clear()
    },
    getItem(key: string) {
      return map.has(key) ? (map.get(key) as string) : null
    },
    key() {
      return null
    },
    removeItem(key: string) {
      map.delete(key)
    },
    setItem(key: string, value: string) {
      map.set(key, value)
    }
  }
}

describe('personalization understanding layout hint', () => {
  it('empty / 仅 confirmed / 仅计数行 / 混合 拓扑', () => {
    expect(buildUnderstandingLayoutHint([], NOW_MS)).toEqual({
      confirmedCount: 0,
      hasUnconfirmedRow: false,
      hasExpiredRow: false,
      showEmptyHint: true
    })

    const onlyConfirmed = buildUnderstandingLayoutHint(
      [
        fact({
          id: 'c1',
          value: 'rag',
          state: 'corroborated',
          credibility: 0.7,
          sources: [{ type: 'manual', ref: 'preference:1', score: 0.7, observedAt: NOW }]
        }),
        fact({
          id: 'c2',
          value: 'hybrid',
          state: 'corroborated',
          credibility: 0.7,
          sources: [{ type: 'imported', ref: 'preference:1', score: 0.7, observedAt: NOW }]
        })
      ],
      NOW_MS
    )
    expect(onlyConfirmed).toEqual({
      confirmedCount: 2,
      hasUnconfirmedRow: false,
      hasExpiredRow: false,
      showEmptyHint: false
    })

    const onlyCounts = buildUnderstandingLayoutHint(
      [
        fact({
          id: 'u1',
          value: 'embeddings',
          state: 'unconfirmed',
          credibility: 0.4,
          sources: [{ type: 'inference', ref: 'note:1', score: 0.4, observedAt: NOW }]
        }),
        fact({
          id: 'e1',
          value: 'gone',
          state: 'invalid',
          credibility: 0.2,
          sources: [{ type: 'inference', ref: 'note:2', score: 0.2, observedAt: NOW }]
        })
      ],
      NOW_MS
    )
    // 有未确认行时不展示 empty hint（与 showUnderstandingEmpty 一致）
    expect(onlyCounts).toEqual({
      confirmedCount: 0,
      hasUnconfirmedRow: true,
      hasExpiredRow: true,
      showEmptyHint: false
    })

    const mixed = buildUnderstandingLayoutHint(
      [
        fact({
          id: 'c1',
          value: 'rag',
          state: 'corroborated',
          credibility: 0.7,
          sources: [{ type: 'manual', ref: 'preference:1', score: 0.7, observedAt: NOW }]
        }),
        fact({
          id: 'u1',
          value: 'embeddings',
          state: 'unconfirmed',
          credibility: 0.4,
          sources: [{ type: 'inference', ref: 'note:1', score: 0.4, observedAt: NOW }]
        }),
        fact({
          id: 'e1',
          value: 'old',
          state: 'corroborated',
          credibility: 0.7,
          validTo: '2020-01-01T00:00:00.000Z',
          sources: [{ type: 'manual', ref: 'preference:1', score: 0.7, observedAt: NOW }]
        })
      ],
      NOW_MS
    )
    expect(mixed).toEqual({
      confirmedCount: 1,
      hasUnconfirmedRow: true,
      hasExpiredRow: true,
      showEmptyHint: false
    })
  })

  it('读写 round-trip；损坏 JSON → null；confirmed 封顶', () => {
    const storage = memoryStorage()
    const hint: UnderstandingLayoutHint = {
      confirmedCount: 3,
      hasUnconfirmedRow: true,
      hasExpiredRow: false,
      showEmptyHint: false
    }
    writeUnderstandingLayoutHint(hint, storage)
    expect(readUnderstandingLayoutHint(storage)).toEqual(hint)
    expect(storage.getItem(UNDERSTANDING_LAYOUT_HINT_KEY)).toContain('"confirmedCount":3')

    storage.setItem(UNDERSTANDING_LAYOUT_HINT_KEY, '{not-json')
    expect(readUnderstandingLayoutHint(storage)).toBeNull()

    const many = Array.from({ length: UNDERSTANDING_LAYOUT_SKELETON_CONFIRMED_CAP + 5 }, (_, i) =>
      fact({
        id: `c${i}`,
        value: `v${i}`,
        state: 'corroborated',
        credibility: 0.7,
        sources: [{ type: 'manual', ref: `preference:${i}`, score: 0.7, observedAt: NOW }]
      })
    )
    expect(buildUnderstandingLayoutHint(many, NOW_MS).confirmedCount).toBe(
      UNDERSTANDING_LAYOUT_SKELETON_CONFIRMED_CAP
    )
  })
})
