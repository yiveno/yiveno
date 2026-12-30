import { describe, expect, it } from 'vitest'

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import {
  RECALL_RESULT_MAX_VISIBLE_DOM,
  RECALL_RESULT_POOL_LIMIT,
  buildRankedRecallPool,
  buildRecallResult,
  filterKeywordMatchesBeforeCollapse,
  recallByKeyword
} from '@/core/recall/build-recall-result'
import {
  getRecallDuplicateKey,
  serializeRecallDuplicateKey
} from '@/core/recall/collapse-recall-duplicates'
import {
  HYBRID_CORROBORATED_DELIVERY_MIN_COSINE,
  HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE
} from '@/core/recall/hybrid-fusion'
import { RECALL_TOP_PICK_MIN_SCORE } from '@/core/recall/keyword-filter'
import type { ParsedRecallClue, RecallObjectType } from '@/core/recall/parse-recall-clue-types'
import type { RecallMatch } from '@/core/recall/recall-result'
import type { MemoryItem } from '@/core/memory/memory-item'
import { memoryItemMatchesObjectType } from '@/core/recall/orchestrate-keyword-recall'

const baseContext = {
  ownerId: '11111111-1111-4111-8111-111111111111',
  sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
  now: () => '2026-07-22T06:00:00.000Z'
}

describe('build-recall-result Top/Also 互斥', () => {
  it('buildRecallResult：top 与 also 下标不相交', () => {
    const matches: RecallMatch[] = [0, 1, 2].map(i => {
      const item = createBookmarkMemoryItem({
        ...baseContext,
        payload: { title: `项${i}`, url: `https://site-${i}.example/${i}` }
      })
      return { item, score: 40 - i, matchedFields: ['title'] }
    })
    const result = buildRecallResult('项', matches)
    expect(result.topPick?.item.id).toBe(matches[0]?.item.id)
    expect(result.alsoPossible.map(m => m.item.id)).toEqual([
      matches[1]?.item.id,
      matches[2]?.item.id
    ])
    expect(result.alsoPossible.some(m => m.item.id === result.topPick?.item.id)).toBe(false)
    expect(result.totalRankedCount).toBe(3)
  })

  it('分数未达 Top Pick 阈值时为 need_a_clue，无 topPick、弱候选进 alsoPossible', () => {
    const matches: RecallMatch[] = [0, 1].map(i => {
      const item = createBookmarkMemoryItem({
        ...baseContext,
        payload: { title: `弱命中${i}`, url: `https://weak-${i}.example/${i}` }
      })
      return {
        item,
        score: RECALL_TOP_PICK_MIN_SCORE - 1 - i,
        matchedFields: ['title'] as const
      }
    })
    const result = buildRecallResult('弱', matches)
    expect(result.outcome).toBe('need_a_clue')
    expect(result.topPick).toBeNull()
    expect(result.alsoPossible.map(m => m.item.id)).toEqual([
      matches[0]?.item.id,
      matches[1]?.item.id
    ])
    expect(result.totalRankedCount).toBe(2)
  })

  it('排序池可超过首屏 PAGE_SIZE，totalRankedCount 反映全池', () => {
    const matches: RecallMatch[] = Array.from({ length: 12 }, (_, i) => {
      const item = createBookmarkMemoryItem({
        ...baseContext,
        payload: { title: `池${i}`, url: `https://pool-${i}.example/${i}` }
      })
      return { item, score: 40 - i, matchedFields: ['title'] }
    })
    const result = buildRecallResult('池', matches)
    expect(result.outcome).toBe('top_pick')
    expect(result.totalRankedCount).toBe(12)
    expect(result.alsoPossible).toHaveLength(11)
  })

  it('stacks N=同 URL 重复数（含写法差异），不是全部含 AI 的命中', () => {
    const items = [
      createBookmarkMemoryItem({
        ...baseContext,
        payload: { title: 'AI工具集官网 1', url: 'https://ai-bot.cn/' }
      }),
      createBookmarkMemoryItem({
        ...baseContext,
        payload: { title: 'AI工具集官网 2', url: 'https://ai-bot.cn' }
      }),
      createBookmarkMemoryItem({
        ...baseContext,
        payload: { title: 'AI工具集官网 3', url: 'https://www.ai-bot.cn/' }
      }),
      createBookmarkMemoryItem({
        ...baseContext,
        payload: { title: 'AI工具集官网 4', url: 'https://ai-bot.cn/' }
      }),
      ...Array.from({ length: 6 }, (_, i) =>
        createBookmarkMemoryItem({
          ...baseContext,
          payload: {
            title: `AI 其它 ${i}`,
            url: `https://other-${i}.example/ai`
          }
        })
      )
    ]

    const result = recallByKeyword(items, 'AI')
    expect(result.outcome).toBe('top_pick')
    const topDomain = result.topPick?.item.payload.domain
    expect(['ai-bot.cn', 'www.ai-bot.cn']).toContain(topDomain)
    expect(result.topPick?.duplicateGroup?.totalCount).toBe(4)
    expect(result.topPick?.duplicateGroup?.siblings).toHaveLength(3)

    const topKey = result.topPick
      ? serializeRecallDuplicateKey(getRecallDuplicateKey(result.topPick.item))
      : null
    for (const also of result.alsoPossible) {
      expect(serializeRecallDuplicateKey(getRecallDuplicateKey(also.item))).not.toBe(topKey)
    }
  })

  it('同站其它 path 不并入 stacks N，但可进 Also', () => {
    const items = [
      createBookmarkMemoryItem({
        ...baseContext,
        payload: { title: 'AI工具集官网', url: 'https://ai-bot.cn/' }
      }),
      createBookmarkMemoryItem({
        ...baseContext,
        payload: { title: 'AI工具集官网 副本', url: 'https://ai-bot.cn/' }
      }),
      createBookmarkMemoryItem({
        ...baseContext,
        payload: { title: 'AI工具集官网 深页', url: 'https://ai-bot.cn/tools' }
      }),
      createBookmarkMemoryItem({
        ...baseContext,
        payload: { title: 'AI 其它站点 A', url: 'https://tools.example/a' }
      }),
      createBookmarkMemoryItem({
        ...baseContext,
        payload: { title: 'AI 其它站点 B', url: 'https://third.example/ai' }
      })
    ]

    const result = recallByKeyword(items, 'AI')
    expect(result.outcome).toBe('top_pick')
    expect(result.topPick?.duplicateGroup?.totalCount).toBe(2)
    expect(result.alsoPossible).toHaveLength(3)
    const alsoTitles = result.alsoPossible.map(m =>
      m.item.type === 'bookmark' ? m.item.payload.title : ''
    )
    expect(alsoTitles).toContain('AI工具集官网 深页')
  })

  it('同域名书签排在融合序第 2 位时进入 alsoPossible', () => {
    const top = createBookmarkMemoryItem({
      ...baseContext,
      payload: { title: '站首页', url: 'https://docs.example/' }
    })
    const sameDomainSecond = createBookmarkMemoryItem({
      ...baseContext,
      payload: { title: '站深页', url: 'https://docs.example/guide' }
    })
    const other = createBookmarkMemoryItem({
      ...baseContext,
      payload: { title: '外站', url: 'https://other.example/a' }
    })
    const matches: RecallMatch[] = [
      { item: top, score: 40, matchedFields: ['title'] },
      { item: sameDomainSecond, score: 35, matchedFields: ['title'] },
      { item: other, score: 30, matchedFields: ['title'] }
    ]
    const result = buildRecallResult('站', matches)
    expect(result.outcome).toBe('top_pick')
    expect(result.topPick?.item.id).toBe(top.id)
    expect(result.alsoPossible.map(m => m.item.id)).toEqual([sameDomainSecond.id, other.id])
  })

  it('同折叠键候选经 buildRankedRecallPool 仍被互斥', () => {
    const a = createBookmarkMemoryItem({
      ...baseContext,
      payload: { title: '同 URL A', url: 'https://same.example/path' }
    })
    const b = createBookmarkMemoryItem({
      ...baseContext,
      payload: { title: '同 URL B', url: 'https://same.example/path' }
    })
    const c = createBookmarkMemoryItem({
      ...baseContext,
      payload: { title: '其它', url: 'https://else.example/x' }
    })
    expect(serializeRecallDuplicateKey(getRecallDuplicateKey(a))).toBe(
      serializeRecallDuplicateKey(getRecallDuplicateKey(b))
    )
    const pool = buildRankedRecallPool(
      [
        { item: a, score: 40, matchedFields: ['title'] },
        { item: b, score: 35, matchedFields: ['title'] },
        { item: c, score: 30, matchedFields: ['title'] }
      ],
      { withTopConflictFilter: true }
    )
    expect(pool.map(m => m.item.id)).toEqual([a.id, c.id])
  })

  it('need_a_clue 路径 withTopConflictFilter=false：同键候选仍按序截取进池', () => {
    const a = createBookmarkMemoryItem({
      ...baseContext,
      payload: { title: '弱同键 A', url: 'https://weak-same.example/p' }
    })
    const b = createBookmarkMemoryItem({
      ...baseContext,
      payload: { title: '弱同键 B', url: 'https://weak-same.example/p' }
    })
    const matches: RecallMatch[] = [
      { item: a, score: RECALL_TOP_PICK_MIN_SCORE - 2, matchedFields: ['title'] },
      { item: b, score: RECALL_TOP_PICK_MIN_SCORE - 3, matchedFields: ['title'] }
    ]
    const result = buildRecallResult('弱同键', matches)
    expect(result.outcome).toBe('need_a_clue')
    expect(result.topPick).toBeNull()
    // need_a_clue 不做同键互斥，按序保留（折叠前若已去重则另论；此处直接传两组）
    expect(result.alsoPossible.map(m => m.item.id)).toEqual([a.id, b.id])

    const poolNoFilter = buildRankedRecallPool(matches, { withTopConflictFilter: false })
    expect(poolNoFilter.map(m => m.item.id)).toEqual([a.id, b.id])
  })

  it(`交付展开上限 RECALL_RESULT_MAX_VISIBLE_DOM=${RECALL_RESULT_MAX_VISIBLE_DOM}，超限截断`, () => {
    const matches: RecallMatch[] = Array.from(
      { length: RECALL_RESULT_MAX_VISIBLE_DOM + 10 },
      (_, i) => {
        const item = createBookmarkMemoryItem({
          ...baseContext,
          payload: { title: `截断${i}`, url: `https://cap-${i}.example/${i}` }
        })
        return { item, score: 40, matchedFields: ['title'] }
      }
    )
    const withFilter = buildRankedRecallPool(matches, { withTopConflictFilter: true })
    const withoutFilter = buildRankedRecallPool(matches, { withTopConflictFilter: false })
    expect(withFilter).toHaveLength(RECALL_RESULT_MAX_VISIBLE_DOM)
    expect(withoutFilter).toHaveLength(RECALL_RESULT_MAX_VISIBLE_DOM)
    const result = buildRecallResult('截断', matches)
    expect(result.totalRankedCount).toBe(RECALL_RESULT_MAX_VISIBLE_DOM)
    // 折叠余量软顶仍保留 POOL_LIMIT 常量（交付截断与之解耦）
    expect(RECALL_RESULT_POOL_LIMIT).toBeGreaterThan(RECALL_RESULT_MAX_VISIBLE_DOM)
  })

  it('大量同 URL 重复书签不得在折叠前挤掉其它互异组（js→JavaScript）', () => {
    // 复现：499+ js-cookie 占满旧 FETCH_LIMIT=500，挡住「现代 JavaScript 教程」
    const cookieFlood = Array.from({ length: 520 }, (_, i) =>
      createBookmarkMemoryItem({
        ...baseContext,
        now: () => `2026-07-22T06:00:${String(i % 60).padStart(2, '0')}.000Z`,
        payload: {
          title: 'js-cookie - npm',
          url: 'https://www.npmjs.com/package/js-cookie'
        }
      })
    )
    const jsTutorial = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: '现代 JavaScript 教程',
        url: 'https://zh.javascript.info/'
      }
    })
    const result = recallByKeyword([...cookieFlood, jsTutorial], 'js')
    expect(result.outcome).toBe('top_pick')
    const rankedTitles = [...(result.topPick ? [result.topPick] : []), ...result.alsoPossible].map(
      m => (m.item.type === 'bookmark' ? m.item.payload.title : m.item.clues.title)
    )
    expect(rankedTitles).toContain('现代 JavaScript 教程')
    expect(rankedTitles).toContain('js-cookie - npm')
    expect(result.totalRankedCount).toBeGreaterThanOrEqual(2)
    const cookie = [...(result.topPick ? [result.topPick] : []), ...result.alsoPossible].find(
      m => m.item.type === 'bookmark' && m.item.payload.title === 'js-cookie - npm'
    )
    expect(cookie?.duplicateGroup?.totalCount).toBe(520)
  })

  it('查询侧无静态缩写扩词：js 不凭字典命中仅含 JavaScript 的标题', () => {
    const exactJs = createBookmarkMemoryItem({
      ...baseContext,
      payload: { title: 'js cheat sheet', url: 'https://example.com/js-cheat' }
    })
    const longCanon = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: 'JavaScript language handbook deep dive',
        url: 'https://example.com/javascript-handbook'
      }
    })

    const merged = filterKeywordMatchesBeforeCollapse([exactJs, longCanon], 'js', {
      minScore: 1,
      behaviorProfile: 'omnibox'
    })
    expect(merged.some(m => m.item.id === exactJs.id)).toBe(true)
    // 无 js→javascript 字典时，仅靠形态：文档侧有 JavaScript→js 才可能命中；本条仅测不靠字典满分冲榜
    expect(merged[0]?.item.id).toBe(exactJs.id)
  })
})

describe('buildRecallResult · bridgeTerms 跨语言交付佐证', () => {
  const enExcerpt = createTextExcerptMemoryItem({
    ...baseContext,
    payload: {
      selectedText:
        'The Intersection Observer API provides a way to asynchronously observe changes in the intersection of a target element with an ancestor.',
      sourceUrl: 'https://developer.mozilla.org/en-US/docs/Web/API/Intersection_Observer_API',
      pageTitle: 'Intersection Observer API - MDN'
    }
  })

  const zhExcerpt = createTextExcerptMemoryItem({
    ...baseContext,
    payload: {
      // 标题须含 ≥2 个等长区分性 CJK bridge（相对长度核）；单核「可见性」不够撑强交付
      selectedText: '元素可见性观察器异步接口用于监听目标与祖先的交叉变化。',
      sourceUrl: 'https://example.com/zh/visibility-observer',
      pageTitle: '可见性观察器接口文档'
    }
  })

  it('中→英：仅 contentTerms 硬滤空；含 bridgeTerms 分计放行英文摘录', () => {
    const matches: RecallMatch[] = [
      { item: enExcerpt, score: RECALL_TOP_PICK_MIN_SCORE + 10, matchedFields: ['embedding'] }
    ]
    const zhOnly: ParsedRecallClue = {
      raw: '那个讲元素可见性异步观察的接口文档',
      contentTerms: ['可见性', '异步', '观察', '接口'],
      confidence: 'medium'
    }
    const empty = buildRecallResult(zhOnly.raw, matches, {
      contentTerms: zhOnly.contentTerms
    })
    expect(empty.outcome).toBe('no_match')

    const zhBridgeTerms = ['visibility', 'asynchronous', 'observer', 'intersection']
    const withBridge: ParsedRecallClue = {
      ...zhOnly,
      bridgeTerms: zhBridgeTerms
    }
    const hit = buildRecallResult(withBridge.raw, matches, {
      contentTerms: withBridge.contentTerms,
      bridgeTerms: zhBridgeTerms
    })
    expect(hit.outcome).toBe('top_pick')
    expect(hit.topPick?.item.id).toBe(enExcerpt.id)
  })

  it('英→中：bridgeTerms 分计放行中文摘录；同语言英文线索不回归', () => {
    const zhMatches: RecallMatch[] = [
      { item: zhExcerpt, score: RECALL_TOP_PICK_MIN_SCORE + 10, matchedFields: ['embedding'] }
    ]
    // 两枚等长 CJK 核均落在标题紧凑字段 → 区分性 bridge 紧凑 ≥2 过强交付
    const enBridgeTerms = ['可见性', '观察器']
    const enClue: ParsedRecallClue = {
      raw: 'async visibility observer interface docs',
      contentTerms: ['async', 'visibility', 'observer', 'interface'],
      bridgeTerms: enBridgeTerms,
      confidence: 'medium'
    }
    const zhHit = buildRecallResult(enClue.raw, zhMatches, {
      contentTerms: enClue.contentTerms,
      bridgeTerms: enBridgeTerms
    })
    expect(zhHit.outcome).toBe('top_pick')
    expect(zhHit.topPick?.item.id).toBe(zhExcerpt.id)

    // 同语言：英文线索 + 英文条目（无 bridge 也过）
    const enMatches: RecallMatch[] = [
      { item: enExcerpt, score: RECALL_TOP_PICK_MIN_SCORE + 10, matchedFields: ['embedding'] }
    ]
    const sameLang: ParsedRecallClue = {
      raw: 'intersection observer asynchronously',
      contentTerms: ['intersection', 'observer', 'asynchronously'],
      confidence: 'medium'
    }
    const sameHit = buildRecallResult(sameLang.raw, enMatches, {
      contentTerms: sameLang.contentTerms
    })
    expect(sameHit.outcome).toBe('top_pick')
    expect(sameHit.topPick?.item.id).toBe(enExcerpt.id)
  })
})

describe('buildRecallResult · 纯语义交付阈值 0.60（扩样基线）', () => {
  it('常量 = 0.60', () => {
    expect(HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE).toBe(0.6)
  })

  it('cos 0.5824 无票：不交付（低于纯语义阈值）', () => {
    const item = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: 'Weekend cooking vlog',
        url: 'https://www.youtube.com/watch?v=pure-sem-low'
      }
    })
    const matches: RecallMatch[] = [{ item, score: 30, matchedFields: ['embedding'] }]
    const result = buildRecallResult('找个讲深海热泉的视频看看', matches, {
      contentTerms: ['深海', '热泉'],
      typeHardGateApplied: true,
      allowPureSemanticDelivery: true,
      semanticSimilarityById: new Map([[item.id, 0.5824]]),
      objectTypes: ['video'],
      matchesObjectType: () => true
    })
    expect(result.outcome).toBe('no_match')
    expect(result.alsoPossible).toHaveLength(0)
  })

  it('cos 0.6103 无票：纯语义弱候选交付', () => {
    const item = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: '帝国反击战',
        url: 'https://www.iqiyi.com/v_empire_probe.html'
      }
    })
    const matches: RecallMatch[] = [{ item, score: 30, matchedFields: ['embedding'] }]
    const result = buildRecallResult('想看星战电影', matches, {
      contentTerms: ['星战'],
      typeHardGateApplied: true,
      allowPureSemanticDelivery: true,
      semanticSimilarityById: new Map([[item.id, 0.6103]]),
      objectTypes: ['video'],
      matchesObjectType: () => true
    })
    expect(result.outcome).toBe('need_a_clue')
    expect(result.alsoPossible.map(m => m.item.id)).toContain(item.id)
  })
})

describe('buildRecallResult · corroborated 交付 cosine 下限 0.45', () => {
  it('常量 = 0.45', () => {
    expect(HYBRID_CORROBORATED_DELIVERY_MIN_COSINE).toBe(0.45)
  })

  function matchByTag(item: MemoryItem, objectType: RecallObjectType): boolean {
    return (item.clues.tags ?? []).includes(objectType)
  }

  it('content 标题类强命中 cos 0.3342：豁免 0.45，可交付', () => {
    const item = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: 'retention policy handbook',
        url: 'https://example.com/retention-low-cos'
      }
    })
    const matches: RecallMatch[] = [
      { item, score: RECALL_TOP_PICK_MIN_SCORE + 5, matchedFields: ['title'] }
    ]
    const result = buildRecallResult('retention article', matches, {
      contentTerms: ['retention'],
      semanticSimilarityById: new Map([[item.id, 0.3342]])
    })
    expect(result.outcome).not.toBe('no_match')
  })

  it('content 仅长正文弱撞 cos 0.3342：仍不交付', () => {
    const item = createTextExcerptMemoryItem({
      ...baseContext,
      payload: {
        selectedText:
          'A long policy appendix about governance, compliance, and archival rotation. The retention clause appears once near the end without bearing the topic.',
        sourceUrl: 'https://example.com/retention-body-low-cos',
        pageTitle: 'Policy appendix',
        domain: 'example.com'
      },
      captureEntry: 'context_menu'
    })
    const matches: RecallMatch[] = [
      { item, score: RECALL_TOP_PICK_MIN_SCORE + 5, matchedFields: ['textExcerpt'] }
    ]
    const result = buildRecallResult('retention article', matches, {
      contentTerms: ['retention'],
      semanticSimilarityById: new Map([[item.id, 0.3342]])
    })
    expect(result.outcome).toBe('no_match')
  })

  it('bridge=1 cos 0.4134（+类型命中）：不交付', () => {
    const item = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: 'alpha intro lecture',
        url: 'https://www.youtube.com/watch?v=bridge-low-cos'
      }
    })
    item.clues.tags = ['video']
    const matches: RecallMatch[] = [
      { item, score: RECALL_TOP_PICK_MIN_SCORE + 5, matchedFields: ['title'] }
    ]
    const result = buildRecallResult('找个讲主题词甲的视频看看', matches, {
      contentTerms: ['主题词甲'],
      bridgeTerms: ['alpha'],
      objectTypes: ['video'],
      matchesObjectType: matchByTag,
      semanticSimilarityById: new Map([[item.id, 0.4134]])
    })
    expect(result.outcome).toBe('no_match')
  })

  it('bridge=1 cos 0.4801（+strong）：交付', () => {
    const item = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: 'alpha intro lecture',
        url: 'https://www.youtube.com/watch?v=bridge-ok-cos'
      }
    })
    const matches: RecallMatch[] = [
      { item, score: RECALL_TOP_PICK_MIN_SCORE + 5, matchedFields: ['title'] }
    ]
    const result = buildRecallResult('找个讲主题词甲的视频看看', matches, {
      contentTerms: ['主题词甲'],
      bridgeTerms: ['alpha'],
      strongSemanticItemIds: new Set([item.id]),
      semanticSimilarityById: new Map([[item.id, 0.4801]])
    })
    expect(result.outcome).not.toBe('no_match')
    expect(
      [result.topPick?.item.id, ...result.alsoPossible.map(m => m.item.id)].filter(Boolean)
    ).toContain(item.id)
  })

  it('cos 缺失 + bridge=2：不拦截，交付', () => {
    const item = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: '光合作用与叶绿体',
        url: 'https://www.youtube.com/watch?v=bridge2-no-cos'
      }
    })
    const matches: RecallMatch[] = [
      { item, score: RECALL_TOP_PICK_MIN_SCORE + 5, matchedFields: ['title'] }
    ]
    const result = buildRecallResult('找个讲植物学的视频看看', matches, {
      contentTerms: ['植物学'],
      bridgeTerms: ['光合作用', '叶绿体']
    })
    expect(result.outcome).not.toBe('no_match')
    expect(
      [result.topPick?.item.id, ...result.alsoPossible.map(m => m.item.id)].filter(Boolean)
    ).toContain(item.id)
  })

  it('精确标题强匹配 cos≥0.60：不受下限影响', () => {
    const item = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: 'Linear Algebra Crash Course',
        url: 'https://www.youtube.com/watch?v=exact-title-high-cos'
      }
    })
    const matches: RecallMatch[] = [
      { item, score: RECALL_TOP_PICK_MIN_SCORE + 10, matchedFields: ['title'] }
    ]
    const result = buildRecallResult('linear algebra video', matches, {
      contentTerms: ['linear', 'algebra'],
      semanticSimilarityById: new Map([[item.id, 0.62]])
    })
    expect(result.outcome).toBe('top_pick')
    expect(result.topPick?.item.id).toBe(item.id)
  })
})

describe('纠错十四-H1 · 同曲 URL 摘录去重', () => {
  const songTrackUrl = 'https://music.example.com/track/wenrou'
  const matchSong = (item: MemoryItem) => memoryItemMatchesObjectType(item, 'song')
  const typeSongOpts = {
    typeAnchor: 'song' as const,
    objectTypes: ['song'] as RecallObjectType[],
    matchesObjectType: matchSong,
    matchesObjectTypeForHardGate: matchSong,
    typeHardGateApplied: true as const
  }

  function songBookmark(id: string): MemoryItem {
    const item = createBookmarkMemoryItem({
      ...baseContext,
      payload: { title: '温柔 - 五月天', url: `${songTrackUrl}/` }
    })
    item.clues.tags = ['song']
    item.id = id
    return item
  }

  function lyricsExcerpt(id: string): MemoryItem {
    const item = createTextExcerptMemoryItem({
      ...baseContext,
      payload: {
        selectedText: '天空好想下雨，我好想住你隔壁，傻站在你家楼下。',
        sourceUrl: `${songTrackUrl}`,
        pageTitle: '温柔 - 五月天 · QQ音乐',
        domain: 'music.example.com'
      },
      captureEntry: 'context_menu'
    })
    item.clues.tags = ['song']
    item.id = id
    return item
  }

  it('同 URL 歌曲书签+歌词摘录：查歌曲仅出书签', () => {
    const bookmarkItem = songBookmark('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1500')
    const lyricItem = lyricsExcerpt('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1501')
    const result = buildRecallResult(
      '温柔 五月天',
      [
        {
          item: lyricItem,
          score: RECALL_TOP_PICK_MIN_SCORE + 25,
          matchedFields: ['textExcerpt']
        },
        {
          item: bookmarkItem,
          score: RECALL_TOP_PICK_MIN_SCORE + 6,
          matchedFields: ['title']
        }
      ],
      typeSongOpts
    )
    const delivered = [result.topPick?.item.id, ...result.alsoPossible.map(m => m.item.id)].filter(
      Boolean
    )
    expect(delivered).toContain(bookmarkItem.id)
    expect(delivered).not.toContain(lyricItem.id)
    expect(result.topPick?.item.id).toBe(bookmarkItem.id)
  })

  it('无歌曲书签：同 URL 歌词摘录仍可出卡', () => {
    const lyricItem = lyricsExcerpt('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1502')
    const result = buildRecallResult(
      '温柔 歌词',
      [
        {
          item: lyricItem,
          score: RECALL_TOP_PICK_MIN_SCORE + 10,
          matchedFields: ['textExcerpt', 'title']
        }
      ],
      typeSongOpts
    )
    const delivered = [result.topPick?.item.id, ...result.alsoPossible.map(m => m.item.id)].filter(
      Boolean
    )
    expect(delivered).toContain(lyricItem.id)
  })

  it('引语摘录（非歌曲代选）：正常出卡', () => {
    const quoteExcerpt = createTextExcerptMemoryItem({
      ...baseContext,
      payload: {
        selectedText: 'To be, or not to be, that is the question.',
        sourceUrl: 'https://shakespeare.example.com/hamlet-act3',
        pageTitle: 'Hamlet Act III',
        domain: 'shakespeare.example.com'
      },
      captureEntry: 'context_menu'
    })
    quoteExcerpt.id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1503'
    const result = buildRecallResult(
      'hamlet quote',
      [
        {
          item: quoteExcerpt,
          score: RECALL_TOP_PICK_MIN_SCORE + 8,
          matchedFields: ['textExcerpt']
        }
      ],
      { contentTerms: ['hamlet'] }
    )
    expect(result.outcome).toBe('top_pick')
    expect(result.topPick?.item.id).toBe(quoteExcerpt.id)
  })
})

describe('纯约束媒体分层保序（score 重排不得跨层）', () => {
  const matchSong = (item: MemoryItem) => memoryItemMatchesObjectType(item, 'song')
  const pureSongOpts = {
    typeAnchor: 'song' as const,
    objectTypes: ['song'] as RecallObjectType[],
    matchesObjectType: matchSong,
    matchesObjectTypeForHardGate: matchSong,
    typeHardGateApplied: true as const
  }

  function deliveredIds(result: ReturnType<typeof buildRecallResult>): string[] {
    return [result.topPick?.item.id, ...result.alsoPossible.map(m => m.item.id)].filter(
      (id): id is string => Boolean(id)
    )
  }

  it('纯约束 song：高分存量弱 tag 摘录不得排在媒体书签之前', () => {
    const olderSongBm = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: '温柔 - 五月天',
        url: 'https://music.example.com/track/wenrou-older'
      }
    })
    olderSongBm.id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1600'
    olderSongBm.clues.tags = ['song']
    olderSongBm.updatedAt = '2026-01-01T00:00:00.000Z'

    const newerSongBm = createBookmarkMemoryItem({
      ...baseContext,
      payload: {
        title: '突然好想你 - 五月天',
        url: 'https://music.example.com/track/turan'
      }
    })
    newerSongBm.id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1601'
    newerSongBm.clues.tags = ['song']
    newerSongBm.updatedAt = '2026-06-01T00:00:00.000Z'

    // 新保存、score 更高的存量弱 tag 摘录（无媒体实证正文）
    const weakTagExcerpt = createTextExcerptMemoryItem({
      ...baseContext,
      payload: {
        selectedText: '今晚心情随笔，想起一些旧事。',
        sourceUrl: 'https://notes.example.com/diary/breakup-mood',
        pageTitle: '心情碎碎念',
        domain: 'notes.example.com'
      },
      captureEntry: 'context_menu'
    })
    weakTagExcerpt.id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1602'
    weakTagExcerpt.clues.tags = ['song', 'diary']
    weakTagExcerpt.clues.summary = 'Personal diary about breakup, not a track page.'
    weakTagExcerpt.updatedAt = '2026-12-01T00:00:00.000Z'

    const result = buildRecallResult(
      '前几天听过的歌',
      [
        {
          item: weakTagExcerpt,
          score: RECALL_TOP_PICK_MIN_SCORE + 30,
          matchedFields: ['title']
        },
        {
          item: olderSongBm,
          score: RECALL_TOP_PICK_MIN_SCORE + 8,
          matchedFields: ['title']
        },
        {
          item: newerSongBm,
          score: RECALL_TOP_PICK_MIN_SCORE + 12,
          matchedFields: ['title']
        }
      ],
      pureSongOpts
    )

    const ids = deliveredIds(result)
    expect(ids).toContain(olderSongBm.id)
    expect(ids).toContain(newerSongBm.id)
    expect(ids).toContain(weakTagExcerpt.id)
    const firstBookmarkIdx = Math.min(ids.indexOf(olderSongBm.id), ids.indexOf(newerSongBm.id))
    expect(ids.indexOf(weakTagExcerpt.id)).toBeGreaterThan(firstBookmarkIdx)
    // 两枚书签均须排在弱 tag 摘录之前（跨层 score 不得抬升摘录）
    expect(ids.indexOf(olderSongBm.id)).toBeLessThan(ids.indexOf(weakTagExcerpt.id))
    expect(ids.indexOf(newerSongBm.id)).toBeLessThan(ids.indexOf(weakTagExcerpt.id))
  })

  it('对偶：非约束路径仍可按 score 重排 rest（高分项可居低分书签前）', () => {
    const head = createBookmarkMemoryItem({
      ...baseContext,
      payload: { title: '主题命中头卡', url: 'https://example.com/head-topic' }
    })
    head.id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1610'

    const lowBookmark = createBookmarkMemoryItem({
      ...baseContext,
      payload: { title: '主题旁支书签', url: 'https://example.com/side-topic' }
    })
    lowBookmark.id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1611'

    const highExcerpt = createTextExcerptMemoryItem({
      ...baseContext,
      payload: {
        selectedText: '主题词密集摘录正文，用于非约束 score 重排对偶。',
        sourceUrl: 'https://example.com/excerpt-topic',
        pageTitle: '主题摘录页',
        domain: 'example.com'
      },
      captureEntry: 'context_menu'
    })
    highExcerpt.id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1612'

    // 无 typeAnchor / 无 contentTerms：不走纯约束分层，rest 仍按 score 重排
    const result = buildRecallResult('主题命中', [
      {
        item: head,
        score: RECALL_TOP_PICK_MIN_SCORE + 40,
        matchedFields: ['title']
      },
      {
        item: lowBookmark,
        score: RECALL_TOP_PICK_MIN_SCORE + 5,
        matchedFields: ['title']
      },
      {
        item: highExcerpt,
        score: RECALL_TOP_PICK_MIN_SCORE + 25,
        matchedFields: ['textExcerpt']
      }
    ])

    const ids = deliveredIds(result)
    expect(ids[0]).toBe(head.id)
    expect(ids.indexOf(highExcerpt.id)).toBeLessThan(ids.indexOf(lowBookmark.id))
  })
})
