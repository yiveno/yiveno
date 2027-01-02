/**
 * 1-102-3：firm 类型证据分层（tier0 软证据 / tier1 carrier-only）、
 * carrier-only 不虚标 constraint_neighborhood（Fits this type）、
 * preferNonExcerptTypeSelectionHead 与首屏多样性重排不跨 tier 抬升。
 */

import { describe, expect, it } from 'vitest'

import { testTranslateEn } from '@/core/i18n/test-translate-en'
import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import { buildRecallCardProof } from '@/core/recall/build-recall-card-proof'
import {
  applyFirstScreenDiversityRerank,
  preferNonExcerptTypeSelectionHead
} from '@/core/recall/build-recall-result'
import { explainRecallMatch } from '@/core/recall/explain-recall-match'
import {
  memoryItemMatchesObjectType,
  memoryItemMatchesObjectTypeForHardGate,
  recallByKeywordWithParsedClue,
  recallMatchesByConstraintNeighborhood
} from '@/core/recall/orchestrate-keyword-recall'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'

const OWNER = '11111111-1111-4111-8111-111111111111'
const PROFILE = '22222222-2222-4222-8222-222222222222'
const NOW_MS = Date.parse('2026-12-31T12:00:00.000Z')

function fixtureUrl(host: string, path: string): string {
  return `https://${host}/${path}`
}

function bookmark(input: {
  id: string
  title: string
  url: string
  tags?: string[]
  savedAt?: string
  summary?: string
}): MemoryItem {
  const savedAt = input.savedAt ?? '2026-12-28T10:00:00.000Z'
  const item = createBookmarkMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    now: () => savedAt,
    payload: { title: input.title, url: input.url },
    ...(input.summary || input.tags
      ? {
          clues: {
            ...(input.summary ? { summary: input.summary } : {}),
            ...(input.tags ? { tags: input.tags } : {})
          }
        }
      : {})
  })
  item.id = input.id
  if (input.tags) {
    item.clues.tags = [...new Set([...input.tags, 'bookmark'])]
  }
  if (input.summary) {
    item.clues.summary = input.summary
  }
  return item
}

function excerpt(input: {
  id: string
  title: string
  text: string
  url?: string
  savedAt?: string
  tags?: string[]
}): MemoryItem {
  const savedAt = input.savedAt ?? '2026-12-28T10:00:00.000Z'
  const item = createTextExcerptMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    now: () => savedAt,
    payload: {
      selectedText: input.text,
      sourceUrl: input.url ?? fixtureUrl('example.org', 'greatwork'),
      pageTitle: input.title
    },
    clues: {
      title: input.title,
      ...(input.tags ? { tags: input.tags } : {})
    }
  })
  item.id = input.id
  return item
}

function rankedPool(result: RecallResult): RecallMatch[] {
  return [...(result.topPick ? [result.topPick] : []), ...result.alsoPossible]
}

describe('1-102-3 · firm 类型证据分层与 carrier-only 不挂 Fits', () => {
  it('firm article 邻域：tier0（article tag 摘录 + 词面书签）按近因排在近期 carrier-only 书签前，carrier-only 不挂 constraint_neighborhood', () => {
    const carrierOnlyRecent = bookmark({
      id: '10000000-0000-4000-8000-000000000001',
      title: 'Workspace Inbox Dashboard',
      url: fixtureUrl('example.com', 'team/inbox'),
      tags: ['page'],
      savedAt: '2026-12-30T10:00:00.000Z'
    })
    const articleSurfaceBookmark = bookmark({
      id: '10000000-0000-4000-8000-000000000002',
      title: 'Great article on Why SaaS Pricing Shifts',
      url: fixtureUrl('example.org', 'saas-pricing'),
      tags: [],
      savedAt: '2026-12-25T10:00:00.000Z'
    })
    const articleTagExcerpt = excerpt({
      id: '10000000-0000-4000-8000-000000000003',
      title: 'How to Do Great Work',
      text: 'Choose a field that matches your curiosity and aptitude.',
      url: fixtureUrl('example.org', 'greatwork'),
      tags: ['article'],
      savedAt: '2026-12-20T10:00:00.000Z'
    })

    expect(memoryItemMatchesObjectType(carrierOnlyRecent, 'article')).toBe(false)
    expect(memoryItemMatchesObjectTypeForHardGate(carrierOnlyRecent, 'article')).toBe(true)
    expect(memoryItemMatchesObjectType(articleSurfaceBookmark, 'article')).toBe(true)
    expect(memoryItemMatchesObjectType(articleTagExcerpt, 'article')).toBe(true)

    const parsed = parseRecallClue('我存的文章', { nowMs: NOW_MS })
    const matches = recallMatchesByConstraintNeighborhood(
      [carrierOnlyRecent, articleTagExcerpt, articleSurfaceBookmark],
      parsed,
      NOW_MS
    )

    expect(matches.map(m => m.item.id)).toEqual([
      articleSurfaceBookmark.id,
      articleTagExcerpt.id,
      carrierOnlyRecent.id
    ])
    expect(matches[0]?.deliveryOrderTier).toBe(0)
    expect(matches[1]?.deliveryOrderTier).toBe(0)
    expect(matches[2]?.deliveryOrderTier).toBe(1)

    expect(matches[0]?.matchedFields).toContain('constraint_neighborhood')
    expect(matches[1]?.matchedFields).toContain('constraint_neighborhood')
    expect(matches[2]?.matchedFields).not.toContain('constraint_neighborhood')

    // 解释层同源跟随 matchedFields：tier0 挂 Fits，carrier-only 不挂 Fits
    const tier0Explain = explainRecallMatch(
      { clue: '我存的文章', matchedFields: matches[0]!.matchedFields, item: matches[0]!.item },
      testTranslateEn
    )
    expect(tier0Explain.primary.toLowerCase()).toContain('fits this type')

    const carrierExplain = explainRecallMatch(
      { clue: '我存的文章', matchedFields: matches[2]!.matchedFields, item: matches[2]!.item },
      testTranslateEn
    )
    expect(carrierExplain.primary.toLowerCase()).not.toContain('fits this type')

    const carrierProof = buildRecallCardProof(matches[2]!, testTranslateEn, { nowMs: NOW_MS })
    expect(carrierProof.matchLines.some(l => l.dimension === 'constraint')).toBe(false)

    // 端到端 orchestrate：tier0 稳居前列且不被近期 carrier-only 压首
    const result = recallByKeywordWithParsedClue(
      [carrierOnlyRecent, articleTagExcerpt, articleSurfaceBookmark],
      'articles I saved',
      { nowMs: NOW_MS }
    )
    const pool = rankedPool(result)
    expect(pool.map(m => m.item.id)).toEqual([
      articleSurfaceBookmark.id,
      articleTagExcerpt.id,
      carrierOnlyRecent.id
    ])
  })

  it('carrier-only 落在软时间窗外时：不挂 constraint_neighborhood，但照旧挂 time_soft_out_of_range', () => {
    const oldCarrier = bookmark({
      id: '10000000-0000-4000-8000-000000000010',
      title: 'Old plain page',
      url: fixtureUrl('example.org', 'old-plain'),
      tags: ['page'],
      savedAt: '2026-10-01T10:00:00.000Z'
    })
    const parsed = parseRecallClue('前几天看的文章', { nowMs: NOW_MS })
    const matches = recallMatchesByConstraintNeighborhood([oldCarrier], parsed, NOW_MS)
    expect(matches).toHaveLength(1)
    expect(matches[0]?.deliveryOrderTier).toBe(1)
    expect(matches[0]?.matchedFields).not.toContain('constraint_neighborhood')
    expect(matches[0]?.matchedFields).toContain('time_soft_out_of_range')
  })
})

describe('1-102-3 · preferNonExcerptTypeSelectionHead 首位证据优先', () => {
  it('头名 article-tag 摘录（tier0）+ carrier-only 书签（tier1）→ 不换头；含全链验证', () => {
    const carrierBookmark = bookmark({
      id: '20000000-0000-4000-8000-000000000001',
      title: 'Random Portal Home',
      url: fixtureUrl('example.com', 'portal'),
      tags: ['page'],
      savedAt: '2026-12-30T10:00:00.000Z'
    })
    const articleTagExcerpt = excerpt({
      id: '20000000-0000-4000-8000-000000000002',
      title: '古代神话与现代叙事',
      text: '神话原型在当代科幻叙事中的回响。',
      url: fixtureUrl('example.org', 'myth-essay'),
      tags: ['article'],
      savedAt: '2026-12-20T10:00:00.000Z'
    })

    const parsed = parseRecallClue('读过的文章', { nowMs: NOW_MS })
    const neighborhood = recallMatchesByConstraintNeighborhood(
      [carrierBookmark, articleTagExcerpt],
      parsed,
      NOW_MS
    )
    expect(neighborhood[0]?.item.id).toBe(articleTagExcerpt.id)
    expect(neighborhood[0]?.deliveryOrderTier).toBe(0)
    expect(neighborhood[1]?.item.id).toBe(carrierBookmark.id)
    expect(neighborhood[1]?.deliveryOrderTier).toBe(1)

    const guarded = preferNonExcerptTypeSelectionHead(neighborhood)
    expect(guarded[0]?.item.id).toBe(articleTagExcerpt.id)

    // 端到端：article-tag 摘录不被 carrier-only 书签顶首
    const result = recallByKeywordWithParsedClue(
      [carrierBookmark, articleTagExcerpt],
      '读过的文章',
      { nowMs: NOW_MS, parsed }
    )
    expect(result.topPick?.item.id).toBe(articleTagExcerpt.id)
    expect(result.alsoPossible.map(m => m.item.id)).toEqual([carrierBookmark.id])
  })

  it('真机形态：tier0 博客划重点（刚刚）+ tier0 书签（3天前）全链「我存的文章」→ 划重点占首、书签第二', () => {
    const blogHighlight = excerpt({
      id: '20000000-0000-4000-8000-000000000005',
      title: 'One Useful Thing — Blog Post on AI',
      text: 'Working with jagged frontier models requires calibrating delegation.',
      url: fixtureUrl('example.org', 'blog/jagged-frontier'),
      tags: ['article'],
      savedAt: '2026-12-31T11:55:00.000Z'
    })
    const olderArticleBookmark = bookmark({
      id: '20000000-0000-4000-8000-000000000006',
      title: 'Component Design Essay',
      url: fixtureUrl('example.com', 'components/overview'),
      tags: ['article'],
      savedAt: '2026-12-28T10:00:00.000Z'
    })

    const parsed = parseRecallClue('我存的文章', { nowMs: NOW_MS })
    const result = recallByKeywordWithParsedClue(
      [olderArticleBookmark, blogHighlight],
      '我存的文章',
      { nowMs: NOW_MS, parsed }
    )
    const pool = rankedPool(result)
    expect(pool.map(m => m.item.id)).toEqual([blogHighlight.id, olderArticleBookmark.id])
    expect(pool[0]?.deliveryOrderTier).toBe(0)
    expect(pool[1]?.deliveryOrderTier).toBe(0)
  })

  it('同 tier 非媒体锚（article）：头名 tier0 摘录 + tier1 书签 + tier0 书签 → 不换头（真机证据：文章划重点为核心资产，同层不让位书签）；媒体锚同 tier 仍换头', () => {
    const tier0Excerpt = excerpt({
      id: '20000000-0000-4000-8000-000000000010',
      title: 'AI 倾诉感观察',
      text: '人们为什么更容易向对话模型倾诉。',
      tags: ['article'],
      savedAt: '2026-12-29T10:00:00.000Z'
    })
    const tier1Bookmark = bookmark({
      id: '20000000-0000-4000-8000-000000000011',
      title: 'Plain Tool Home',
      url: fixtureUrl('example.com', 'tool'),
      tags: ['page'],
      savedAt: '2026-12-30T10:00:00.000Z'
    })
    const tier0Bookmark = bookmark({
      id: '20000000-0000-4000-8000-000000000012',
      title: 'Deep Dive Article on Systems',
      url: fixtureUrl('example.org', 'systems-post'),
      tags: ['article'],
      savedAt: '2026-12-24T10:00:00.000Z'
    })

    const parsed = parseRecallClue('我存的文章', { nowMs: NOW_MS })
    const raw = recallMatchesByConstraintNeighborhood(
      [tier1Bookmark, tier0Bookmark, tier0Excerpt],
      parsed,
      NOW_MS
    )
    const byId = new Map(raw.map(m => [m.item.id, m]))
    const ordered = [
      byId.get(tier0Excerpt.id)!,
      byId.get(tier1Bookmark.id)!,
      byId.get(tier0Bookmark.id)!
    ]
    // 非媒体锚（article）：同 tier 划重点不让位书签
    const guardedNonMedia = preferNonExcerptTypeSelectionHead(ordered, 'article')
    expect(guardedNonMedia[0]?.item.id).toBe(tier0Excerpt.id)

    // 媒体锚（video）：同 tier 摘录仍跳过 tier1、换 tier0 书签占首
    const guardedMedia = preferNonExcerptTypeSelectionHead(ordered, 'video')
    expect(guardedMedia[0]?.item.id).toBe(tier0Bookmark.id)
  })

  it('头名 carrier-only 摘录（tier1）+ 证据书签（tier0）→ 非媒体与媒体锚均正常换头（候选 tier 严格更优）', () => {
    const carrierExcerpt = excerpt({
      id: '20000000-0000-4000-8000-000000000020',
      title: 'Weekly standup summary',
      text: 'Walked through the quarterly milestones and release dates.',
      tags: [],
      savedAt: '2026-12-30T10:00:00.000Z'
    })
    const evidenceBookmark = bookmark({
      id: '20000000-0000-4000-8000-000000000021',
      title: 'Longform Article',
      url: fixtureUrl('example.org', 'longform'),
      tags: ['article'],
      savedAt: '2026-12-20T10:00:00.000Z'
    })
    const parsed = parseRecallClue('我存的文章', { nowMs: NOW_MS })
    const raw = recallMatchesByConstraintNeighborhood(
      [carrierExcerpt, evidenceBookmark],
      parsed,
      NOW_MS
    )
    const byId = new Map(raw.map(m => [m.item.id, m]))
    const carrierMatch = byId.get(carrierExcerpt.id)!
    const evidenceMatch = byId.get(evidenceBookmark.id)!
    expect(carrierMatch.deliveryOrderTier).toBe(1)
    expect(evidenceMatch.deliveryOrderTier).toBe(0)
    const swapped = preferNonExcerptTypeSelectionHead([carrierMatch, evidenceMatch], 'article')
    expect(swapped[0]?.item.id).toBe(evidenceBookmark.id)
  })

  it('无 deliveryOrderTier 旧形态 → 非媒体锚不换头，媒体锚（video/song）维持换头', () => {
    const ex = excerpt({
      id: '20000000-0000-4000-8000-000000000030',
      title: 'Untitled excerpt',
      text: 'Just a snippet.',
      savedAt: '2026-12-30T10:00:00.000Z'
    })
    const bm = bookmark({
      id: '20000000-0000-4000-8000-000000000031',
      title: 'Untitled bookmark',
      url: fixtureUrl('example.org', 'page'),
      savedAt: '2026-12-29T10:00:00.000Z'
    })
    // 无类型纯时间邻域不打 deliveryOrderTier
    const parsed = parseRecallClue('刚存的', { nowMs: NOW_MS })
    const matches = recallMatchesByConstraintNeighborhood([ex, bm], parsed, NOW_MS)
    expect(matches.every(m => m.deliveryOrderTier === undefined)).toBe(true)

    // 非媒体锚（article / 未传）：无 tier 头名摘录不动
    expect(preferNonExcerptTypeSelectionHead(matches, 'article')[0]?.item.id).toBe(ex.id)
    expect(preferNonExcerptTypeSelectionHead(matches)[0]?.item.id).toBe(ex.id)

    // 媒体锚（video / song）：无 tier 维持现行换头
    expect(preferNonExcerptTypeSelectionHead(matches, 'video')[0]?.item.id).toBe(bm.id)
    expect(preferNonExcerptTypeSelectionHead(matches, 'song')[0]?.item.id).toBe(bm.id)
  })
})

describe('1-102-3 · 文档词面 clueOnly（documentation/docs/tutorial/readme 仅线索侧）', () => {
  it('书签 summary 含 documentation 且无 article tag → 软证据 false、硬门 true（carrier-only）；线索「我存的docs」仍解析 article；邻域排真文章后且不挂 Fits', () => {
    const docBookmark = bookmark({
      id: '25000000-0000-4000-8000-000000000001',
      title: 'Ant Design Components Overview',
      url: fixtureUrl('ant.design', 'components/overview'),
      tags: ['page'],
      summary: 'Component library documentation and API overview.',
      savedAt: '2026-12-30T10:00:00.000Z'
    })
    const articleExcerpt = excerpt({
      id: '25000000-0000-4000-8000-000000000002',
      title: 'One Useful Thing — Blog Essay',
      text: 'How AI reshapes everyday knowledge work.',
      url: fixtureUrl('example.org', 'blog/ai-work'),
      tags: ['article'],
      savedAt: '2026-12-25T10:00:00.000Z'
    })

    expect(memoryItemMatchesObjectType(docBookmark, 'article')).toBe(false)
    expect(memoryItemMatchesObjectTypeForHardGate(docBookmark, 'article')).toBe(true)

    const docsClueParsed = parseRecallClue('我存的docs', { nowMs: NOW_MS })
    expect(docsClueParsed.objectTypes).toContain('article')

    const parsed = parseRecallClue('我存的文章', { nowMs: NOW_MS })
    const neighborhood = recallMatchesByConstraintNeighborhood(
      [docBookmark, articleExcerpt],
      parsed,
      NOW_MS
    )
    expect(neighborhood.map(m => m.item.id)).toEqual([articleExcerpt.id, docBookmark.id])
    expect(neighborhood[0]?.deliveryOrderTier).toBe(0)
    expect(neighborhood[1]?.deliveryOrderTier).toBe(1)
    expect(neighborhood[1]?.matchedFields).not.toContain('constraint_neighborhood')

    // 库内只有文档书签时，「我存的文章」仍正常出卡不假空
    const docOnlyResult = recallByKeywordWithParsedClue([docBookmark], '我存的文章', {
      nowMs: NOW_MS,
      parsed
    })
    expect(docOnlyResult.outcome).not.toBe('no_match')
    const docOnlyPool = rankedPool(docOnlyResult)
    expect(docOnlyPool.map(m => m.item.id)).toEqual([docBookmark.id])
    expect(docOnlyPool[0]?.matchedFields).not.toContain('constraint_neighborhood')
  })
})

describe('1-102-3 · 首屏多样性重排不跨 tier 抬升', () => {
  it('同 host 的 5 条 tier0 文章不被不同 host 的 tier1 carrier-only 挤出首屏', () => {
    const tier0Items = [1, 2, 3, 4, 5].map(idx =>
      bookmark({
        id: `30000000-0000-4000-8000-00000000000${idx}`,
        title: `Essay ${idx}`,
        url: fixtureUrl('example.org', `essay-${idx}`),
        tags: ['article'],
        savedAt: `2026-12-2${idx}T10:00:00.000Z`
      })
    )
    const tier1OtherHost = bookmark({
      id: '30000000-0000-4000-8000-000000000099',
      title: 'Other Site Homepage',
      url: fixtureUrl('example.com', 'home'),
      tags: ['page'],
      savedAt: '2026-12-30T10:00:00.000Z'
    })

    const parsed = parseRecallClue('我存的文章', { nowMs: NOW_MS })
    const neighborhood = recallMatchesByConstraintNeighborhood(
      [tier1OtherHost, ...tier0Items],
      parsed,
      NOW_MS
    )
    const reranked = applyFirstScreenDiversityRerank(neighborhood, {
      pageSize: 5,
      clue: '我存的文章'
    })

    const firstScreen = reranked.slice(0, 5)
    expect(firstScreen.every(m => m.deliveryOrderTier === 0)).toBe(true)
    expect(firstScreen.some(m => m.item.id === tier1OtherHost.id)).toBe(false)
    expect(reranked[0]?.item.id).toBe(neighborhood[0]?.item.id)
  })
})

describe('1-102-3 · 负例与回归守卫', () => {
  it('firm video / song 邻域序不变（全 tier0、近因序、均挂 constraint_neighborhood）', () => {
    const videoNew = bookmark({
      id: '40000000-0000-4000-8000-000000000001',
      title: 'Rust Async Explained',
      url: 'https://www.youtube.com/watch?v=interstellar',
      tags: ['video'],
      savedAt: '2026-12-29T10:00:00.000Z'
    })
    const videoOld = bookmark({
      id: '40000000-0000-4000-8000-000000000002',
      title: 'WebGPU Intro Movie',
      url: 'https://stream.example.org/v_fantastic4',
      tags: ['video'],
      savedAt: '2026-12-25T10:00:00.000Z'
    })
    const videoParsed = parseRecallClue('我存的视频', { nowMs: NOW_MS })
    const videoMatches = recallMatchesByConstraintNeighborhood(
      [videoOld, videoNew],
      videoParsed,
      NOW_MS
    )
    expect(videoMatches.map(m => m.item.id)).toEqual([videoNew.id, videoOld.id])
    expect(videoMatches.every(m => m.deliveryOrderTier === 0)).toBe(true)
    expect(videoMatches.every(m => m.matchedFields.includes('constraint_neighborhood'))).toBe(true)

    const songNew = bookmark({
      id: '40000000-0000-4000-8000-000000000003',
      title: '晴天 - 周杰伦',
      url: 'https://y.qq.com/n/ryqq/songDetail/001qingtian',
      tags: ['song'],
      savedAt: '2026-12-29T10:00:00.000Z'
    })
    const songOld = bookmark({
      id: '40000000-0000-4000-8000-000000000004',
      title: '稻香 - 周杰伦',
      url: 'https://y.qq.com/n/ryqq/songDetail/002daoxiang',
      tags: ['song'],
      savedAt: '2026-12-24T10:00:00.000Z'
    })
    const songParsed = parseRecallClue('我存的歌', { nowMs: NOW_MS })
    const songMatches = recallMatchesByConstraintNeighborhood(
      [songOld, songNew],
      songParsed,
      NOW_MS
    )
    expect(songMatches.map(m => m.item.id)).toEqual([songNew.id, songOld.id])
    expect(songMatches.every(m => m.deliveryOrderTier === 0)).toBe(true)
    expect(songMatches.every(m => m.matchedFields.includes('constraint_neighborhood'))).toBe(true)
  })

  it('hedged 类型 tier 维持现状（0/1），无证据不挂 constraint_neighborhood', () => {
    const withVideo = bookmark({
      id: '40000000-0000-4000-8000-000000000010',
      title: 'Dune Film Analysis',
      url: 'https://www.youtube.com/watch?v=interstellar',
      tags: ['video'],
      savedAt: '2026-12-20T10:00:00.000Z'
    })
    const plainNote = excerpt({
      id: '40000000-0000-4000-8000-000000000011',
      title: 'Grocery list',
      text: 'Milk and eggs',
      tags: [],
      savedAt: '2026-12-30T10:00:00.000Z'
    })
    const parsed = parseRecallClue('好像是电影来着？', { nowMs: NOW_MS })
    const matches = recallMatchesByConstraintNeighborhood([plainNote, withVideo], parsed, NOW_MS)
    expect(matches.map(m => m.item.id)).toEqual([withVideo.id, plainNote.id])
    expect(matches[0]?.deliveryOrderTier).toBe(0)
    expect(matches[1]?.deliveryOrderTier).toBe(1)
    expect(matches[0]?.matchedFields).toContain('constraint_neighborhood')
    expect(matches[1]?.matchedFields).not.toContain('constraint_neighborhood')
  })

  it('firm + hedged 并存：deliveryOrderTier 编码 firm*2+hedged 严格保字典序', () => {
    const firm0Hedged0 = bookmark({
      id: '40000000-0000-4000-8000-000000000020',
      title: 'Article about documentary film',
      url: 'https://www.youtube.com/watch?v=interstellar',
      tags: ['article'],
      savedAt: '2026-12-10T10:00:00.000Z'
    })
    const firm0Hedged1 = bookmark({
      id: '40000000-0000-4000-8000-000000000021',
      title: 'Pure text essay',
      url: fixtureUrl('example.org', 'essay-1'),
      tags: ['article'],
      savedAt: '2026-12-15T10:00:00.000Z'
    })
    const firm1Hedged0 = bookmark({
      id: '40000000-0000-4000-8000-000000000022',
      title: 'Stream clip',
      url: fixtureUrl('www.youtube.com', 'watch?v=clip2'),
      tags: ['page'],
      savedAt: '2026-12-20T10:00:00.000Z'
    })
    const firm1Hedged1 = bookmark({
      id: '40000000-0000-4000-8000-000000000023',
      title: 'Plain homepage',
      url: fixtureUrl('example.org', 'plain-home'),
      tags: ['page'],
      savedAt: '2026-12-30T10:00:00.000Z'
    })

    const parsed: ParsedRecallClue = {
      raw: '文章，好像也带视频',
      contentTerms: [],
      confidence: 'medium',
      objectTypes: ['article', 'video'],
      typeAnchor: 'article',
      certainty: {
        objectTypes: { article: 'firm', video: 'hedge' }
      }
    }

    const matches = recallMatchesByConstraintNeighborhood(
      [firm1Hedged1, firm1Hedged0, firm0Hedged1, firm0Hedged0],
      parsed,
      NOW_MS
    )
    expect(matches.map(m => m.item.id)).toEqual([
      firm0Hedged0.id,
      firm0Hedged1.id,
      firm1Hedged0.id,
      firm1Hedged1.id
    ])
    expect(matches.map(m => m.deliveryOrderTier)).toEqual([0, 1, 2, 3])
    expect(matches[0]?.matchedFields).toContain('constraint_neighborhood')
    expect(matches[1]?.matchedFields).toContain('constraint_neighborhood')
    expect(matches[2]?.matchedFields).toContain('constraint_neighborhood')
    expect(matches[3]?.matchedFields).not.toContain('constraint_neighborhood')
  })

  it('excludeObjectTypes 硬滤不变：M-E1（不要视频要文章）与 M-E4（不要歌不要视频存的文章）零泄漏', () => {
    const videoItem = bookmark({
      id: '40000000-0000-4000-8000-000000000030',
      title: 'Tutorial video',
      url: 'https://www.youtube.com/watch?v=interstellar',
      tags: ['video'],
      savedAt: '2026-12-30T12:00:00.000Z'
    })
    const songItem = bookmark({
      id: '40000000-0000-4000-8000-000000000031',
      title: '晴天 - 周杰伦',
      url: 'https://y.qq.com/n/ryqq/songDetail/001qingtian',
      tags: ['song'],
      savedAt: '2026-12-30T11:00:00.000Z'
    })
    const articleItem = bookmark({
      id: '40000000-0000-4000-8000-000000000032',
      title: 'Architecture Notes',
      url: fixtureUrl('example.org', 'arch-notes'),
      tags: ['article'],
      savedAt: '2026-12-20T10:00:00.000Z'
    })
    const carrierItem = bookmark({
      id: '40000000-0000-4000-8000-000000000033',
      title: 'Plain Page',
      url: fixtureUrl('example.org', 'plain-page'),
      tags: ['page'],
      savedAt: '2026-12-29T10:00:00.000Z'
    })
    const corpus = [videoItem, songItem, articleItem, carrierItem]

    const me1Parsed: ParsedRecallClue = {
      raw: '不要视频，要文章',
      contentTerms: [],
      confidence: 'medium',
      objectTypes: ['article'],
      typeAnchor: 'article',
      excludeObjectTypes: ['video']
    }
    const me1 = recallByKeywordWithParsedClue(corpus, me1Parsed.raw, {
      nowMs: NOW_MS,
      parsed: me1Parsed
    })
    const me1Pool = rankedPool(me1)
    expect(me1Pool.some(m => memoryItemMatchesObjectType(m.item, 'video'))).toBe(false)
    expect(me1Pool[0]?.item.id).toBe(articleItem.id)

    const me4Parsed: ParsedRecallClue = {
      raw: '不要歌不要视频，存的文章',
      contentTerms: [],
      confidence: 'medium',
      objectTypes: ['article'],
      typeAnchor: 'article',
      excludeObjectTypes: ['song', 'video']
    }
    const me4 = recallByKeywordWithParsedClue(corpus, me4Parsed.raw, {
      nowMs: NOW_MS,
      parsed: me4Parsed
    })
    const me4Pool = rankedPool(me4)
    expect(me4Pool.some(m => memoryItemMatchesObjectType(m.item, 'song'))).toBe(false)
    expect(me4Pool.some(m => memoryItemMatchesObjectType(m.item, 'video'))).toBe(false)
    expect(me4Pool.map(m => m.item.id)).toEqual([articleItem.id, carrierItem.id])
  })

  it('库内只有 carrier-only 时仍正常出卡不假空，只是全部 tier1 且不挂 Fits', () => {
    const carrier1 = bookmark({
      id: '40000000-0000-4000-8000-000000000040',
      title: 'Dashboard Alpha',
      url: fixtureUrl('example.com', 'alpha'),
      tags: ['page'],
      savedAt: '2026-12-29T10:00:00.000Z'
    })
    const carrier2 = bookmark({
      id: '40000000-0000-4000-8000-000000000041',
      title: 'Dashboard Beta',
      url: fixtureUrl('example.com', 'beta'),
      tags: ['page'],
      savedAt: '2026-12-25T10:00:00.000Z'
    })

    const result = recallByKeywordWithParsedClue([carrier2, carrier1], '我存的文章', {
      nowMs: NOW_MS
    })
    expect(result.outcome).not.toBe('no_match')
    const pool = rankedPool(result)
    expect(pool.map(m => m.item.id)).toEqual([carrier1.id, carrier2.id])
    expect(pool.every(m => m.deliveryOrderTier === 1)).toBe(true)
    expect(pool.every(m => !m.matchedFields.includes('constraint_neighborhood'))).toBe(true)
  })
})
