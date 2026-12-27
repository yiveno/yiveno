/**
 * FZ-14：首屏两级软后置多样性 + 裁决尾池回拼 + SANE fuse A0 余量回填。
 */

import { describe, expect, it } from 'vitest'

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import { applyLlmAdjudicationToResult } from '@/core/recall/adjudicate/apply-llm-adjudication'
import type { LlmAdjudicateValidated } from '@/core/recall/adjudicate/llm-adjudicate-types'
import {
  RECALL_RESULT_MAX_VISIBLE_DOM,
  RECALL_RESULT_PAGE_SIZE,
  buildRankedRecallPool,
  buildRecallResult,
  clueExplicitlyContainsDiversityHost,
  recallItemDiversityCanonicalUrl,
  recallItemDiversityHost
} from '@/core/recall/build-recall-result'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'
import { applySaneFusionToResult } from '@/core/recall/sane/apply-sane-fusion-to-result'

const baseContext = {
  ownerId: '11111111-1111-4111-8111-111111111111',
  sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
  now: () => '2026-07-22T06:00:00.000Z'
}

function bookmarkMatch(title: string, url: string, score: number, id?: string): RecallMatch {
  const item = createBookmarkMemoryItem({
    ...baseContext,
    payload: { title, url }
  })
  return {
    item: id ? { ...item, id } : item,
    score,
    matchedFields: ['title']
  }
}

function excerptMatch(
  selectedText: string,
  sourceUrl: string,
  score: number,
  id?: string
): RecallMatch {
  const item = createTextExcerptMemoryItem({
    ...baseContext,
    payload: {
      selectedText,
      pageTitle: selectedText.slice(0, 24),
      sourceUrl,
      origin: 'auto_extract'
    }
  })
  return {
    item: id ? { ...item, id } : item,
    score,
    matchedFields: ['textExcerpt']
  }
}

function rankedIds(result: RecallResult): string[] {
  const ids: string[] = []
  if (result.topPick) ids.push(result.topPick.item.id)
  for (const match of result.alsoPossible) ids.push(match.item.id)
  return ids
}

describe('FZ-14 · 多样性 URL / host 原语', () => {
  it('剥 hash 后 bookmark.url 与 excerpt.sourceUrl 同源', () => {
    const bm = bookmarkMatch('书签', 'https://www.Docs.Example/path#section', 40).item
    const ex = excerptMatch('摘录正文足够长', 'https://docs.example/path', 35).item
    expect(recallItemDiversityCanonicalUrl(bm)).toBe(recallItemDiversityCanonicalUrl(ex))
    expect(recallItemDiversityHost(bm)).toBe('docs.example')
    expect(recallItemDiversityHost(ex)).toBe('docs.example')
  })

  it('clue 显式含 host / 注册后缀；无词表', () => {
    expect(clueExplicitlyContainsDiversityHost('notes on docs.example guide', 'docs.example')).toBe(
      true
    )
    expect(
      clueExplicitlyContainsDiversityHost('look at example.com later', 'docs.example.com')
    ).toBe(true)
    expect(clueExplicitlyContainsDiversityHost('generic topic clue', 'docs.example')).toBe(false)
  })
})

describe('FZ-14 · buildRankedRecallPool 首屏多样性', () => {
  it('异域族 5 张 + 目标书签排第 6 → 重排后目标进 Top5 且 totalRankedCount===6 不丢尾', () => {
    const sameHost = Array.from({ length: 5 }, (_, i) =>
      bookmarkMatch(
        `同站 ${i}`,
        `https://same-paper.example/p/${i}`,
        50 - i,
        `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa0${i}`
      )
    )
    const target = bookmarkMatch(
      '异站目标 APA',
      'https://other-paper.example/apa',
      40,
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1'
    )
    const pool = buildRankedRecallPool([...sameHost, target], {
      withTopConflictFilter: true,
      clue: 'APA paper citation style'
    })
    expect(pool).toHaveLength(6)
    expect(pool[0]?.item.id).toBe(sameHost[0]!.item.id)
    const top5Ids = pool.slice(0, RECALL_RESULT_PAGE_SIZE).map(m => m.item.id)
    expect(top5Ids).toContain(target.item.id)
    // host 软后置：至少一张原同站被挤到第 6 位起（异族不足时回填仍可再占首屏）
    const demotedSame = pool
      .slice(RECALL_RESULT_PAGE_SIZE)
      .filter(m => sameHost.some(s => s.item.id === m.item.id))
    expect(demotedSame.length).toBeGreaterThan(0)

    const result = buildRecallResult('APA paper citation style', [...sameHost, target])
    expect(result.outcome).toBe('top_pick')
    expect(result.totalRankedCount).toBe(6)
    expect(rankedIds(result).slice(0, 5)).toContain(target.item.id)
    expect(rankedIds(result)).toContain(sameHost[4]!.item.id)
  })

  it('单站全池 6 张同 host → 回填首屏满 5，不假空', () => {
    const matches = Array.from({ length: 6 }, (_, i) =>
      bookmarkMatch(
        `单站 ${i}`,
        `https://only-host.example/item/${i}`,
        50 - i,
        `cccccccc-cccc-4ccc-8ccc-cccccccccc0${i}`
      )
    )
    const pool = buildRankedRecallPool(matches, {
      withTopConflictFilter: true,
      clue: 'generic topic without host'
    })
    expect(pool.slice(0, RECALL_RESULT_PAGE_SIZE)).toHaveLength(5)
    expect(pool).toHaveLength(6)
    expect(pool.map(m => m.item.id)).toEqual(matches.map(m => m.item.id))
  })

  it('同 URL 书签 + 4 摘录 + 异站目标 → 同源占 1 席、异站进第 2 席', () => {
    const sharedUrl = 'https://shared.example/article'
    const bm = bookmarkMatch('同源书签', sharedUrl, 50, 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1')
    const excerpts = Array.from({ length: 4 }, (_, i) =>
      excerptMatch(
        `自动摘录正文 ${i} 足够长以区分折叠键`,
        `${sharedUrl}#frag-${i}`,
        49 - i,
        `eeeeeeee-eeee-4eee-8eee-eeeeeeeeee0${i}`
      )
    )
    const other = bookmarkMatch(
      '异站目标',
      'https://foreign.example/target',
      45,
      'ffffffff-ffff-4fff-8fff-fffffffffff1'
    )
    const pool = buildRankedRecallPool([bm, ...excerpts, other], {
      withTopConflictFilter: true,
      clue: 'topic without explicit host'
    })
    expect(pool[0]?.item.id).toBe(bm.item.id)
    // 同源 URL 软后置后异站进第 2 席（回填前同源至多 1；回填可再占 3–5）
    expect(pool[1]?.item.id).toBe(other.item.id)
    expect(pool).toHaveLength(6)
    expect(pool.map(m => m.item.id)).toEqual(
      expect.arrayContaining([bm.item.id, other.item.id, ...excerpts.map(e => e.item.id)])
    )
  })

  it('无 clue 时跳过 host 级，仍做 URL 级', () => {
    const sharedUrl = 'https://shared-only-url.example/x'
    const bm = bookmarkMatch('书签', sharedUrl, 50)
    const ex = excerptMatch('摘录正文足够长区分', sharedUrl, 49)
    const otherA = bookmarkMatch('同站 A', 'https://shared-only-url.example/a', 48)
    const otherB = bookmarkMatch('同站 B', 'https://shared-only-url.example/b', 47)
    const otherC = bookmarkMatch('同站 C', 'https://shared-only-url.example/c', 46)
    const foreign = bookmarkMatch('异站', 'https://foreign-only.example/y', 40)
    const pool = buildRankedRecallPool([bm, ex, otherA, otherB, otherC, foreign], {
      withTopConflictFilter: true
    })
    expect(pool[0]?.item.id).toBe(bm.item.id)
    // URL 级仍挡同 URL 摘录进首屏第二席；无 clue 不挡同 host 超额
    expect(pool.slice(0, 5).map(m => m.item.id)).not.toContain(ex.item.id)
    expect(pool.slice(0, 5).map(m => m.item.id)).toContain(otherA.item.id)
    expect(pool.slice(0, 5).map(m => m.item.id)).toContain(otherB.item.id)
    expect(pool.slice(0, 5).map(m => m.item.id)).toContain(otherC.item.id)
  })

  it('clue 显式含 host 时跳过该 host 席位上限', () => {
    const matches = [
      ...Array.from({ length: 4 }, (_, i) =>
        bookmarkMatch(`站内 ${i}`, `https://named-host.example/p/${i}`, 50 - i)
      ),
      bookmarkMatch('异站', 'https://other-named.example/z', 30)
    ]
    const pool = buildRankedRecallPool(matches, {
      withTopConflictFilter: true,
      clue: 'find page on named-host.example docs'
    })
    const top5Hosts = pool.slice(0, 5).map(m => recallItemDiversityHost(m.item))
    expect(top5Hosts.filter(h => h === 'named-host.example').length).toBeGreaterThan(2)
  })
})

describe('FZ-14 · applyLlmAdjudicationToResult 尾池回拼', () => {
  it('found：目标进首屏且 prior 尾池保留；total≤20', () => {
    const family = Array.from({ length: 5 }, (_, i) =>
      bookmarkMatch(`族 ${i}`, `https://family.example/${i}`, 50 - i)
    )
    const target = bookmarkMatch('目标', 'https://target.example/x', 44)
    const prior = buildRecallResult('APA paper without host', [...family, target])
    expect(prior.totalRankedCount).toBe(6)
    expect(rankedIds(prior).slice(0, 5)).toContain(target.item.id)

    const adjudicatePool = rankedIds(prior)
      .slice(0, 5)
      .map(id => {
        const match = [...(prior.topPick ? [prior.topPick] : []), ...prior.alsoPossible].find(
          m => m.item.id === id
        )
        return match!
      })
    const validated: LlmAdjudicateValidated = {
      mode: 'topic',
      verdict: 'found',
      verdictConsistent: true,
      candidates: adjudicatePool.map((m, i) => ({
        id: m.item.id,
        judgment:
          i === adjudicatePool.findIndex(x => x.item.id === target.item.id) ? 'strong' : 'weak',
        reason: 'relevant'
      }))
    }
    const next = applyLlmAdjudicationToResult(prior, adjudicatePool, validated)
    expect(next.outcome).toBe('top_pick')
    expect(rankedIds(next).slice(0, 5)).toContain(target.item.id)
    expect(next.totalRankedCount).toBe(6)
    expect(next.totalRankedCount).toBeLessThanOrEqual(RECALL_RESULT_MAX_VISIBLE_DOM)
    // 未进裁决窗的尾项按 prior 序回拼
    for (const id of rankedIds(prior)) {
      expect(rankedIds(next)).toContain(id)
    }
  })

  it('weak_only：回拼尾池；verdict none → total===0 不回拼', () => {
    const sharedUrl = 'https://none-case.example/article'
    const bm = bookmarkMatch('书签', sharedUrl, 50)
    const excerpts = Array.from({ length: 4 }, (_, i) =>
      excerptMatch(`摘录 ${i} 正文足够长`, `${sharedUrl}#${i}`, 49 - i)
    )
    const other = bookmarkMatch('异站', 'https://none-foreign.example/t', 45)
    const prior = buildRecallResult('topic clue', [bm, ...excerpts, other])
    expect(prior.totalRankedCount).toBe(6)

    const weakValidated: LlmAdjudicateValidated = {
      mode: 'topic',
      verdict: 'weak_only',
      verdictConsistent: true,
      candidates: [
        { id: bm.item.id, judgment: 'weak', reason: 'weak hit' },
        { id: other.item.id, judgment: 'weak', reason: 'weak hit' }
      ]
    }
    const pool = [bm, other]
    const weakNext = applyLlmAdjudicationToResult(prior, pool, weakValidated)
    expect(weakNext.outcome).toBe('need_a_clue')
    expect(weakNext.totalRankedCount).toBeGreaterThan(2)
    expect(weakNext.totalRankedCount).toBe(prior.totalRankedCount)

    const noneValidated: LlmAdjudicateValidated = {
      mode: 'topic',
      verdict: 'none',
      verdictConsistent: true,
      candidates: [
        { id: bm.item.id, judgment: 'unrelated', reason: 'no' },
        { id: other.item.id, judgment: 'unrelated', reason: 'no' }
      ]
    }
    const noneNext = applyLlmAdjudicationToResult(prior, pool, noneValidated)
    expect(noneNext.outcome).toBe('no_match')
    expect(noneNext.totalRankedCount).toBe(0)
    expect(noneNext.alsoPossible).toEqual([])
  })
})

describe('FZ-14 · applySaneFusionToResult fuse A0 余量回填', () => {
  it('fuse：首屏 5 席后 A0 余量顺延至 ≤20，不硬截到 5', () => {
    const a0Matches = Array.from({ length: 12 }, (_, i) =>
      bookmarkMatch(
        `A0-${i}`,
        `https://a0-fuse.example/${i}`,
        100 - i,
        `a0000000-0000-4000-8000-0000000000${i.toString(16).padStart(2, '0')}`
      )
    )
    const a0Result: RecallResult = {
      outcome: 'top_pick',
      topPick: a0Matches[0]!,
      alsoPossible: a0Matches.slice(1),
      totalRankedCount: a0Matches.length,
      clue: 'fuse tail fill'
    }
    const fused = applySaneFusionToResult({
      a0Result,
      a1SelectedIds: [a0Matches[3]!.item.id, a0Matches[5]!.item.id],
      abstain: false,
      keywordLeaderProtected: false,
      meta: { status: 'applied' }
    })
    expect(fused.saneFusion?.mode).toBe('fuse')
    expect(fused.topPick?.item.id).toBe(a0Matches[0]!.item.id)
    expect(fused.totalRankedCount).toBe(12)
    expect(fused.totalRankedCount).toBeLessThanOrEqual(RECALL_RESULT_MAX_VISIBLE_DOM)
    expect(rankedIds(fused)).toEqual(expect.arrayContaining(a0Matches.map(m => m.item.id)))
  })

  it('abstain_empty / abstain_keep_top1 行为保持', () => {
    const a0Matches = Array.from({ length: 8 }, (_, i) =>
      bookmarkMatch(`keep-${i}`, `https://abstain.example/${i}`, 90 - i)
    )
    const a0Result: RecallResult = {
      outcome: 'top_pick',
      topPick: a0Matches[0]!,
      alsoPossible: a0Matches.slice(1),
      totalRankedCount: a0Matches.length,
      clue: 'abstain'
    }
    const empty = applySaneFusionToResult({
      a0Result,
      a1SelectedIds: [],
      abstain: true,
      keywordLeaderProtected: false,
      meta: { status: 'applied' }
    })
    expect(empty.totalRankedCount).toBe(0)
    expect(empty.saneFusion?.mode).toBe('abstain_empty')

    const keep = applySaneFusionToResult({
      a0Result,
      a1SelectedIds: [a0Matches[2]!.item.id],
      abstain: true,
      keywordLeaderProtected: true,
      meta: { status: 'applied' }
    })
    expect(keep.saneFusion?.mode).toBe('abstain_keep_top1')
    expect(keep.totalRankedCount).toBe(1)
    expect(keep.topPick?.item.id).toBe(a0Matches[0]!.item.id)
  })
})
