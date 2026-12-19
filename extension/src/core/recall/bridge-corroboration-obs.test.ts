/**
 * bridge 佐证观测快照 / 聚合计数：无 clue；票数与交付路径可区分。
 */
import { describe, expect, it } from 'vitest'

import {
  aggregateBridgeCorroborationCounts,
  buildBridgeCorroborationObsSnapshot,
  countSameLanguageBridgeTerms
} from '@/core/recall/bridge-corroboration-obs'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'

const ownerId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const profileId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

function excerptItem(input: { id: string; selectedText: string; pageTitle: string }): MemoryItem {
  return {
    id: input.id,
    ownerId,
    sourceLocalProfileId: profileId,
    type: 'text_excerpt',
    payload: {
      selectedText: input.selectedText,
      sourceUrl: 'https://example.com/x',
      pageTitle: input.pageTitle,
      domain: 'example.com'
    },
    clues: {
      title: input.pageTitle,
      textExcerpt: input.selectedText,
      keywords: [],
      entities: [],
      tags: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z'
  }
}

describe('bridge-corroboration-obs', () => {
  it('同文种锚：中文 content 计 CJK bridge', () => {
    expect(countSameLanguageBridgeTerms(['数学'], ['线性代数', 'algebra', 'calculus'])).toBe(1)
    expect(countSameLanguageBridgeTerms(['math'], ['algebra', '线性代数'])).toBe(1)
  })

  it('快照含 bridgeTerms 与票数；交付路径可区分；无 clue 字段', () => {
    const target = excerptItem({
      id: '00000000-0000-4000-8000-000000000010',
      pageTitle: '线性代数导论',
      selectedText: '线性代数基础'
    })
    const wrong = excerptItem({
      id: '00000000-0000-4000-8000-000000000011',
      pageTitle: '辩证法导论',
      selectedText: '哲学辩证法'
    })
    const candidates: RecallMatch[] = [
      { item: target, score: 10, matchedFields: ['embedding'] },
      { item: wrong, score: 12, matchedFields: ['embedding'] }
    ]
    const result: RecallResult = {
      outcome: 'need_a_clue',
      topPick: null,
      alsoPossible: [{ item: wrong, score: 12, matchedFields: ['embedding'] }],
      totalRankedCount: 1,
      clue: '找个讲数学的视频看看'
    }
    const snapshot = buildBridgeCorroborationObsSnapshot({
      contentTerms: ['数学'],
      bridgeTerms: ['线性代数', 'algebra'],
      candidates,
      result,
      semanticSimilarityById: new Map([
        [target.id, 0.4289],
        [wrong.id, 0.5824]
      ]),
      strongSemanticItemIds: new Set([wrong.id])
    })
    expect(snapshot.bridgeTerms).toEqual(['线性代数', 'algebra'])
    expect(snapshot.contentTerms).toEqual(['数学'])
    expect(snapshot.candidates[0]?.bridgeHitCount).toBeGreaterThanOrEqual(1)
    expect(snapshot.candidates[0]?.deliveryPath).toBe('none')
    expect(snapshot.candidates[1]?.deliveryPath).toBe('pure-semantic')
    expect(snapshot).not.toHaveProperty('clue')

    const counts = aggregateBridgeCorroborationCounts(snapshot)
    expect(counts.bridgeTermCount).toBe(2)
    expect(counts.sameLanguageBridgeCount).toBe(1)
    expect(counts.pureSemanticDeliveryCount).toBe(1)
    expect(counts.corroboratedDeliveryCount).toBe(0)
    expect(counts.strongCount).toBe(1)
    expect(JSON.stringify(counts)).not.toContain('找个讲数学')
    expect(JSON.stringify(counts)).not.toContain('线性代数导论')
  })
})
