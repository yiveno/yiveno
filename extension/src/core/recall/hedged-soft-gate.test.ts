/**
 * P0-C hedged 软门契约：对冲 time/type 降软；佐证门与 exclude 硬排除不放宽。
 */
import { describe, expect, it } from 'vitest'

import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import {
  applyParsedClueScoreBoosts,
  filterMatchesByParsedTimeRange,
  filterMatchesByTypeAnchor,
  RECALL_ORCHESTRATION_OBJECT_TYPE_BOOST,
  RECALL_ORCHESTRATION_TIME_SOFT_IN_RANGE_BOOST,
  recallByKeywordWithParsedClue,
  shouldApplyTypeHardGate,
  shouldHardFilterByTime
} from '@/core/recall/orchestrate-keyword-recall'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import type { RecallMatch } from '@/core/recall/recall-result'
import { filterMatchesByExcludeObjectTypes } from '@/core/recall/exclude-object-types'
import { memoryItemMatchesObjectType } from '@/core/recall/orchestrate-keyword-recall'
import {
  clueHasHedgeSurface,
  isObjectTypeHedged,
  isTimeRangeHedged
} from '@/core/recall/hedged-soft-gate'

const OWNER = '11111111-1111-4111-8111-111111111111'
const PROFILE = '22222222-2222-4222-8222-222222222222'
const NOW_MS = Date.parse('2026-07-25T12:00:00.000Z')

function bookmark(input: {
  id: string
  title: string
  url: string
  tags: string[]
  createdAt: string
}): ReturnType<typeof createBookmarkMemoryItem> {
  const item = createBookmarkMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    now: () => input.createdAt,
    payload: { title: input.title, url: input.url }
  })
  item.id = input.id
  item.clues.tags = input.tags
  item.createdAt = input.createdAt
  item.updatedAt = input.createdAt
  return item
}

function rankedIds(result: { topPick: RecallMatch | null; alsoPossible: RecallMatch[] }): string[] {
  return [result.topPick?.item.id, ...result.alsoPossible.map(m => m.item.id)].filter(
    (id): id is string => Boolean(id)
  )
}

/** 上周窗内视频 + 窗外同内容文章 + 窗外无内容噪声 */
function hedgedVault() {
  const inWeekVideo = bookmark({
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa3001',
    title: 'React concurrent rendering talk',
    url: 'https://www.youtube.com/watch?v=react-week',
    tags: ['video'],
    createdAt: '2026-07-20T10:00:00.000Z'
  })
  const outWeekArticle = bookmark({
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa3002',
    title: 'React concurrent rendering notes',
    url: 'https://example.com/articles/react-concurrent',
    tags: ['article'],
    createdAt: '2026-06-01T10:00:00.000Z'
  })
  const noise = bookmark({
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa3003',
    title: 'Unrelated cooking blog',
    url: 'https://example.com/cooking',
    tags: ['article'],
    createdAt: '2026-07-20T11:00:00.000Z'
  })
  return { inWeekVideo, outWeekArticle, noise, items: [noise, outWeekArticle, inWeekVideo] }
}

describe('hedged-soft-gate · 规则路径 certainty', () => {
  it('对冲词面产出 timeRange/objectTypes hedge，且不把对冲残片当 contentTerms', () => {
    const parsed = parseRecallClue('好像是上周的 React 视频', { nowMs: NOW_MS })
    expect(clueHasHedgeSurface('好像是上周的 React 视频')).toBe(true)
    expect(parsed.certainty?.timeRange).toBe('hedge')
    expect(parsed.certainty?.objectTypes?.video).toBe('hedge')
    expect(parsed.contentTerms).toEqual(['react'])
    expect(isTimeRangeHedged(parsed)).toBe(true)
    expect(isObjectTypeHedged(parsed, 'video')).toBe(true)
  })

  it('英文 maybe/I think 同口径', () => {
    const maybe = parseRecallClue('maybe last week video about React', { nowMs: NOW_MS })
    expect(maybe.certainty?.timeRange).toBe('hedge')
    expect(maybe.certainty?.objectTypes?.video).toBe('hedge')
    expect(maybe.contentTerms).toEqual(['react'])

    const think = parseRecallClue('I think last week React video', { nowMs: NOW_MS })
    expect(think.certainty?.timeRange).toBe('hedge')
    expect(think.certainty?.objectTypes?.video).toBe('hedge')
  })

  it('非对冲线索不打 hedge', () => {
    const parsed = parseRecallClue('上周的 React 视频', { nowMs: NOW_MS })
    expect(parsed.certainty).toBeUndefined()
    expect(isTimeRangeHedged(parsed)).toBe(false)
    expect(shouldHardFilterByTime(parsed)).toBe(true)
    expect(shouldApplyTypeHardGate('video', parsed.raw, parsed)).toBe(true)
  })
})

describe('hedged-soft-gate · 消费侧软门（非仅标记存在）', () => {
  it('对冲：内容佐证成立但时间/类型不完全命中时不得假诚实空；命中者靠前', () => {
    const { inWeekVideo, outWeekArticle, noise, items } = hedgedVault()
    const clue = '好像是上周的 React 视频'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })

    expect(shouldHardFilterByTime(parsed)).toBe(false)
    expect(shouldApplyTypeHardGate('video', clue, parsed)).toBe(false)

    const result = recallByKeywordWithParsedClue(items, clue, { nowMs: NOW_MS, parsed })
    expect(result.outcome).not.toBe('no_match')
    const ids = rankedIds(result)
    expect(ids).toContain(outWeekArticle.id)
    expect(ids).toContain(inWeekVideo.id)
    expect(ids).not.toContain(noise.id)
    // 时间+类型双命中应压过仅内容命中的窗外文章
    expect(ids.indexOf(inWeekVideo.id)).toBeLessThan(ids.indexOf(outWeekArticle.id))
  })

  it('对冲软加分：窗内/类型命中分更高', () => {
    const { inWeekVideo, outWeekArticle } = hedgedVault()
    const parsed = parseRecallClue('好像是上周的 React 视频', { nowMs: NOW_MS })
    const inBoost = applyParsedClueScoreBoosts(
      { item: inWeekVideo, score: 20, matchedFields: ['title'] },
      parsed,
      NOW_MS
    )
    const outBoost = applyParsedClueScoreBoosts(
      { item: outWeekArticle, score: 20, matchedFields: ['title'] },
      parsed,
      NOW_MS
    )
    expect(inBoost.score).toBe(
      20 + RECALL_ORCHESTRATION_OBJECT_TYPE_BOOST + RECALL_ORCHESTRATION_TIME_SOFT_IN_RANGE_BOOST
    )
    expect(outBoost.score).toBe(20)
    expect(inBoost.score).toBeGreaterThan(outBoost.score)
  })

  it('对冲下 excludeObjectTypes 仍硬排除视频', () => {
    const { inWeekVideo, outWeekArticle, items } = hedgedVault()
    const clue = '好像是上周的 React，不要视频'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    expect(parsed.excludeObjectTypes).toContain('video')

    const result = recallByKeywordWithParsedClue(items, clue, { nowMs: NOW_MS, parsed })
    const ids = rankedIds(result)
    expect(ids).not.toContain(inWeekVideo.id)
    expect(ids).toContain(outWeekArticle.id)

    const filtered = filterMatchesByExcludeObjectTypes(
      [
        { item: inWeekVideo, score: 30, matchedFields: ['title'] },
        { item: outWeekArticle, score: 20, matchedFields: ['title'] }
      ],
      parsed.excludeObjectTypes,
      memoryItemMatchesObjectType
    )
    expect(filtered.map(m => m.item.id)).toEqual([outWeekArticle.id])
  })

  it('非 hedged 时间/类型硬语义不退化', () => {
    const { inWeekVideo, outWeekArticle, items } = hedgedVault()
    const clue = '上周的 React 视频'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    expect(shouldHardFilterByTime(parsed)).toBe(true)
    expect(shouldApplyTypeHardGate('video', clue, parsed)).toBe(true)

    const timed = filterMatchesByParsedTimeRange(
      [
        { item: inWeekVideo, score: 20, matchedFields: ['title'] },
        { item: outWeekArticle, score: 20, matchedFields: ['title'] }
      ],
      parsed,
      NOW_MS
    )
    expect(timed.map(m => m.item.id)).toEqual([inWeekVideo.id])

    const typed = filterMatchesByTypeAnchor(
      [
        { item: inWeekVideo, score: 20, matchedFields: ['title'] },
        { item: outWeekArticle, score: 20, matchedFields: ['title'] }
      ],
      'video',
      { clue, parsed }
    )
    expect(typed.map(m => m.item.id)).toEqual([inWeekVideo.id])

    const result = recallByKeywordWithParsedClue(items, clue, { nowMs: NOW_MS, parsed })
    const ids = rankedIds(result)
    expect(ids).toContain(inWeekVideo.id)
    expect(ids).not.toContain(outWeekArticle.id)
  })

  it('contentTerms 无佐证时仍诚实空（hedged 不放宽成全库弱池）', () => {
    const { noise, items } = hedgedVault()
    const clue = '好像是上周的 XenonRetention 视频'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    expect(parsed.certainty?.timeRange).toBe('hedge')
    expect(parsed.contentTerms.some(t => /xenon/i.test(t))).toBe(true)

    const result = recallByKeywordWithParsedClue(items, clue, { nowMs: NOW_MS, parsed })
    expect(result.outcome).toBe('no_match')
    expect(rankedIds(result)).not.toContain(noise.id)
  })
})
