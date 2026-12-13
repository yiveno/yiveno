/**
 * 纯低置信时间 + 无内容词 + 无类型 → missing_topic，不出假 top_pick。
 */
import { describe, expect, it } from 'vitest'

import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import {
  recallByKeywordWithParsedClue,
  shouldRecallByConstraintNeighborhood
} from '@/core/recall/orchestrate-keyword-recall'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import { hasRecallTopicAnchor, withRecallTopic } from '@/core/recall/recall-topic'

const NOW_MS = Date.parse('2026-07-28T12:00:00.000Z')
const OWNER = 'owner-low-time'
const PROFILE = 'profile-low-time'

function inRangeItems() {
  return [10, 15, 20].map(daysAgo =>
    createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => new Date(NOW_MS - daysAgo * 86_400_000).toISOString(),
      payload: {
        title: `Item ${daysAgo}d ago`,
        url: `https://x.example/${daysAgo}`
      },
      clues: {}
    })
  )
}

describe('约束邻域 · 纯低置信时间假命中关闭', () => {
  it('上次那个 → 不进约束邻域；missing_topic；无 top_pick', () => {
    const clue = '上次那个'
    const parsed = withRecallTopic(parseRecallClue(clue, { nowMs: NOW_MS }))
    expect(parsed.timeRange?.label).toBe('a_while_ago')
    expect(parsed.timeConfidence ?? 'low').toBeTruthy()
    expect(hasRecallTopicAnchor(parsed)).toBe(false)
    expect(shouldRecallByConstraintNeighborhood(parsed)).toBe(false)

    const result = recallByKeywordWithParsedClue(inRangeItems(), clue, {
      nowMs: NOW_MS,
      parsed
    })
    expect(result.emptyKind).toBe('missing_topic')
    expect(result.topPick).toBeNull()
    expect(result.outcome).toBe('no_match')
  })

  it('高置信时间（yesterday）无内容词仍走约束邻域', () => {
    const clue = 'yesterday'
    const parsed = withRecallTopic(parseRecallClue(clue, { nowMs: NOW_MS }))
    expect(parsed.timeRange?.label).toBe('yesterday')
    expect(parsed.contentTerms).toEqual([])
    expect(shouldRecallByConstraintNeighborhood(parsed)).toBe(true)
  })

  it('低置信时间 + 类型约束（无内容词）仍走约束邻域', () => {
    const parsed = withRecallTopic({
      raw: 'a while ago video',
      contentTerms: [],
      confidence: 'low',
      timeRange: {
        from: '2026-06-28T00:00:00.000Z',
        to: '2026-07-24T23:59:59.999Z',
        label: 'a_while_ago'
      },
      timeConfidence: 'low',
      objectTypes: ['video']
    })
    expect(shouldRecallByConstraintNeighborhood(parsed)).toBe(true)
  })

  it('那玩意儿 / 继续 / 就它 首轮不呈 top_pick（写明落点）', () => {
    const items = inRangeItems()
    const landings: Record<string, string> = {}
    for (const clue of ['那玩意儿', '继续', '就它']) {
      const parsed = withRecallTopic(parseRecallClue(clue, { nowMs: NOW_MS }))
      const result = recallByKeywordWithParsedClue(items, clue, { nowMs: NOW_MS, parsed })
      expect(result.topPick, clue).toBeNull()
      expect(result.outcome, clue).not.toBe('top_pick')
      landings[clue] = result.emptyKind ?? result.outcome
    }
    // 实测落点：那玩意儿 → missing_topic；继续/就它 → no_match（无 emptyKind）
    expect(landings['那玩意儿']).toBe('missing_topic')
    expect(landings['继续']).toBe('no_match')
    expect(landings['就它']).toBe('no_match')
  })
})
