import { describe, expect, it } from 'vitest'

import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import {
  enrichEmptyRecallResult,
  findRelatedGuessMatch,
  findRelatedGuessMatches,
  hasStrongRecallConstraints,
  isSoftOrHedgedRecallTime
} from '@/core/recall/enrich-empty-recall-result'
import { shouldRecallByConstraintNeighborhood } from '@/core/recall/orchestrate-keyword-recall'
import { hasRecallTopicAnchor } from '@/core/recall/recall-topic'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import type { MemoryItem } from '@/core/memory/memory-item'

const NOW_MS = Date.parse('2026-08-08T12:00:00.000Z')

const baseContext = {
  ownerId: '11111111-1111-4111-8111-111111111111',
  sourceLocalProfileId: '22222222-2222-4222-8222-222222222222'
}

function videoBookmark(createdAt: string, title: string): MemoryItem {
  const item = createBookmarkMemoryItem({
    ...baseContext,
    now: () => createdAt,
    payload: { title, url: 'https://example.com/v', domain: 'example.com' }
  })
  return {
    ...item,
    createdAt,
    updatedAt: createdAt,
    clues: {
      ...item.clues,
      tags: [...item.clues.tags, 'video'],
      title
    }
  }
}

describe('enrichEmptyRecallResult', () => {
  it('强约束 = 时间 + 类型，或仅 typeAnchor', () => {
    const parsed = parseRecallClue('the movie I watched yesterday', { nowMs: NOW_MS })
    expect(hasStrongRecallConstraints(parsed)).toBe(true)
    const typeOnly = parseRecallClue('帮我找一个缓解心情的歌', { nowMs: NOW_MS })
    expect(typeOnly.typeAnchor).toBe('song')
    expect(hasStrongRecallConstraints(typeOnly)).toBe(true)
  })

  it('仅类型锚硬门空 → constrained_none 且不挂猜测', () => {
    const parsed = parseRecallClue('帮我找一个缓解心情的歌', { nowMs: NOW_MS })
    const result = enrichEmptyRecallResult(
      {
        outcome: 'no_match',
        topPick: null,
        alsoPossible: [],
        totalRankedCount: 0,
        clue: parsed.raw,
        emptyKind: 'constrained_none'
      },
      [videoBookmark('2026-07-01T10:00:00.000Z', 'Old film notes')],
      parsed
    )
    expect(result.emptyKind).toBe('constrained_none')
    expect(result.relatedGuess).toBeNull()
  })

  it('类型锚在库内有证据、本轮主题未命中 → unconstrained（勿误报类型空）', () => {
    const parsed = parseRecallClue('想看漫威电影', { nowMs: NOW_MS })
    expect(parsed.typeAnchor).toBe('video')
    const result = enrichEmptyRecallResult(
      {
        outcome: 'no_match',
        topPick: null,
        alsoPossible: [],
        totalRankedCount: 0,
        clue: parsed.raw
      },
      [videoBookmark('2026-07-01T10:00:00.000Z', 'Unrelated cooking vlog')],
      parsed
    )
    expect(result.emptyKind).toBe('unconstrained')
    expect(result.relatedGuess).toBeNull()
  })

  it('firm 窗内无同类 → constrained_none + 最近同类猜测', () => {
    const parsed = parseRecallClue('the movie I watched yesterday', { nowMs: NOW_MS })
    expect(parsed.timeConfidence).toBe('high')
    expect(isSoftOrHedgedRecallTime(parsed)).toBe(false)
    const older = videoBookmark('2026-07-01T10:00:00.000Z', 'Old film notes')
    const result = enrichEmptyRecallResult(
      {
        outcome: 'no_match',
        topPick: null,
        alsoPossible: [],
        totalRankedCount: 0,
        clue: parsed.raw
      },
      [older],
      parsed
    )
    expect(result.emptyKind).toBe('constrained_none')
    expect(result.relatedGuess?.item.id).toBe(older.id)
  })

  it('soft/hedged 窗外同类 → 回落 need_a_clue 全池，不得只挂 1 张 guess', () => {
    const parsed = parseRecallClue('the movie I watched a few days ago', { nowMs: NOW_MS })
    expect(isSoftOrHedgedRecallTime(parsed)).toBe(true)
    const older = videoBookmark('2026-07-01T10:00:00.000Z', 'Old film notes')
    const older2 = videoBookmark('2026-07-02T10:00:00.000Z', 'Older film notes 2')
    const result = enrichEmptyRecallResult(
      {
        outcome: 'no_match',
        topPick: null,
        alsoPossible: [],
        totalRankedCount: 0,
        clue: parsed.raw,
        emptyKind: 'constrained_none',
        relatedGuess: null
      },
      [older, older2],
      parsed
    )
    expect(result.outcome).not.toBe('no_match')
    expect(result.relatedGuess == null).toBe(true)
    const pool = [...(result.topPick ? [result.topPick] : []), ...result.alsoPossible]
    expect(pool.map(m => m.item.id)).toEqual(expect.arrayContaining([older.id, older2.id]))
    expect(findRelatedGuessMatches([older, older2], parsed).length).toBe(2)
  })

  it('窗内已有同类 → 不报库空（避免误伤 Filter 漏检）', () => {
    const parsed = parseRecallClue('the movie I watched yesterday', { nowMs: NOW_MS })
    const inWindow = videoBookmark('2026-08-07T15:00:00.000Z', 'Yesterday clip')
    const result = enrichEmptyRecallResult(
      {
        outcome: 'no_match',
        topPick: null,
        alsoPossible: [],
        totalRankedCount: 0,
        clue: parsed.raw
      },
      [inWindow],
      parsed
    )
    expect(result.emptyKind).toBe('unconstrained')
    expect(result.relatedGuess).toBeNull()
  })

  it('无同类条目时 relatedGuess 为 null', () => {
    const parsed = parseRecallClue('the movie I watched yesterday', { nowMs: NOW_MS })
    expect(findRelatedGuessMatch([], parsed)).toBeNull()
  })

  it('H-topic：无主题锚 → missing_topic 且禁挂猜测', () => {
    const parsed = parseRecallClue('A word that was learned before', { nowMs: NOW_MS })
    expect(hasRecallTopicAnchor(parsed)).toBe(false)
    const older = videoBookmark('2026-07-01T10:00:00.000Z', 'Old film notes')
    const result = enrichEmptyRecallResult(
      {
        outcome: 'no_match',
        topPick: null,
        alsoPossible: [],
        totalRankedCount: 0,
        clue: parsed.raw
      },
      [older],
      parsed
    )
    expect(result.emptyKind).toBe('missing_topic')
    expect(result.relatedGuess).toBeNull()
  })

  it('H-topic：有内容词即有主题锚', () => {
    const parsed = parseRecallClue('that privacy article I read', { nowMs: NOW_MS })
    expect(hasRecallTopicAnchor(parsed)).toBe(true)
  })

  it('H-topic：仅类型+时间（无内容词）不算主题锚，但走约束邻域仍可检索', () => {
    const parsed = parseRecallClue('the movie I watched yesterday', { nowMs: NOW_MS })
    expect(hasRecallTopicAnchor(parsed)).toBe(false)
    expect(shouldRecallByConstraintNeighborhood(parsed)).toBe(true)
  })
})
