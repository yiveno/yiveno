import { describe, expect, it } from 'vitest'

import type { MemoryItem } from '@/core/memory/memory-item'
import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import {
  allDistinctiveContentTermsAbsentInCorpus,
  buildContentTermDocumentFrequency,
  computeDistinctiveContentMeta,
  countDistinctiveBridgeCompactHitsWithHostBonus,
  effectiveContentTermsForRecall,
  fieldCorroboratesTerm,
  filterContentTermsAppearingOnMatches,
  filterMatchesByContentTermCorroboration,
  findMixedScriptScarcePresentFullyAbsentOthers,
  HYBRID_CORROBORATION_SOFT_PENALTY,
  itemCorroboratesContentTerms,
  minDistinctiveBridgeCompactHitsForStrongDelivery,
  normalizeContentTermsForCorroboration,
  parsedClueForTimeSoftReopen,
  resolveStrongDeliveryGateOutcome,
  retrievalContentTerms,
  shouldAttemptTimeSoftReopen,
  shouldSuppressMixedAbsenceBridgeElevation,
  softPenalizeMatchesByContentTermCorroboration
} from '@/core/recall/content-term-corroboration'
import { buildRecallResult } from '@/core/recall/build-recall-result'
import {
  HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE,
  HYBRID_STRONG_SEMANTIC_MIN_COSINE
} from '@/core/recall/hybrid-fusion'
import { RECALL_TOP_PICK_MIN_SCORE } from '@/core/recall/keyword-filter-weights'
import type { ParsedRecallClue, RecallObjectType } from '@/core/recall/parse-recall-clue-types'
import type { RecallMatch } from '@/core/recall/recall-result'
import {
  aggregateBridgeCorroborationCounts,
  buildBridgeCorroborationObsSnapshot
} from '@/core/recall/bridge-corroboration-obs'

const ownerId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const profileId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

function excerptItem(input: {
  id: string
  selectedText: string
  pageTitle?: string
  note?: string
  sourceUrl?: string
  createdAt?: string
}): MemoryItem {
  return {
    id: input.id,
    ownerId,
    sourceLocalProfileId: profileId,
    type: 'text_excerpt',
    payload: {
      selectedText: input.selectedText,
      sourceUrl: input.sourceUrl ?? 'https://docs.google.com/document/d/x',
      pageTitle: input.pageTitle ?? 'Notes',
      domain: 'docs.google.com'
    },
    clues: {
      title: input.pageTitle ?? 'Notes',
      textExcerpt: input.selectedText,
      keywords: [],
      entities: [],
      tags: [],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0,
      ...(input.note ? { note: input.note } : {}),
      ...(input.sourceUrl ? { sourceUrl: input.sourceUrl } : {})
    },
    createdAt: input.createdAt ?? '2026-09-10T12:00:00.000Z',
    updatedAt: input.createdAt ?? '2026-09-10T12:00:00.000Z'
  }
}

const standupScrap = excerptItem({
  id: '11111111-1111-4111-8111-111111111111',
  selectedText: 'Standup scrap — blockers copied from yesterday.',
  note: 'wait on vendor SSO reply',
  sourceUrl: 'https://docs.google.com/document/d/yivenoProbeStandupScrap01'
})

const retentionArticle = excerptItem({
  id: '22222222-2222-4222-8222-222222222222',
  selectedText: 'Cloud recording retention and who can download',
  pageTitle: 'Zoom support',
  sourceUrl: 'https://support.zoom.com/hc/en/article?id=zm_kb_recording',
  createdAt: '2026-09-03T12:00:00.000Z'
})

const yesterdayHighParsed: ParsedRecallClue = {
  raw: 'that article I saved yesterday about retention',
  timeRange: {
    from: '2026-09-10T00:00:00.000Z',
    to: '2026-09-10T23:59:59.999Z',
    label: 'yesterday'
  },
  timeConfidence: 'high',
  objectTypes: ['article'],
  contentTerms: ['retention'],
  confidence: 'high'
}

describe('fieldCorroboratesTerm', () => {
  it('形态缩写：js→JavaScript、rn→React Native（与评分层对齐）', () => {
    expect(fieldCorroboratesTerm('JavaScript tutorial', 'js')).toBe(true)
    expect(fieldCorroboratesTerm('React Native guide', 'rn')).toBe(true)
  })

  it('形态缩写负例：无关字段 / 单字符不进缩写分支', () => {
    expect(fieldCorroboratesTerm('Python handbook', 'js')).toBe(false)
    // 单字符：仍只走子串等既有分支（长度守卫与评分层一致）；无关字段无子串 → false
    expect(fieldCorroboratesTerm('Python handbook', 'j')).toBe(false)
  })

  it('短词 APA：禁止 a paper / Japan / 全小写多词窗伪命中；TitleCase / 真 APA 放行', () => {
    expect(fieldCorroboratesTerm('a paper', 'apa')).toBe(false)
    expect(fieldCorroboratesTerm('Japan', 'apa')).toBe(false)
    expect(fieldCorroboratesTerm('a practical approach', 'apa')).toBe(false)
    expect(fieldCorroboratesTerm('APA Formatting and Style Guide', 'apa')).toBe(true)
    expect(fieldCorroboratesTerm('React Native', 'rn')).toBe(true)
    expect(fieldCorroboratesTerm('JavaScript', 'js')).toBe(true)
  })

  it('异域短词同形态对偶：rfc / sql 不靠 compact 跨空格伪命中', () => {
    expect(fieldCorroboratesTerm('a perfect cup', 'rfc')).toBe(false)
    expect(fieldCorroboratesTerm('RFC 9110 HTTP Semantics', 'rfc')).toBe(true)
    expect(fieldCorroboratesTerm('casual query language notes', 'sql')).toBe(false)
    expect(fieldCorroboratesTerm('SQL Pocket Guide', 'sql')).toBe(true)
  })

  it('连字符 / 下划线等价：react-native ≡ react native ≡ reactnative', () => {
    expect(fieldCorroboratesTerm('React Native guide', 'react-native')).toBe(true)
    expect(fieldCorroboratesTerm('reactnative handbook', 'react-native')).toBe(true)
    expect(fieldCorroboratesTerm('css grid layout', 'css_grid')).toBe(true)
    expect(fieldCorroboratesTerm('Python handbook', 'react-native')).toBe(false)
  })

  it('df 短词不被 a paper / Japan 伪命中膨大', () => {
    const noise = createBookmarkMemoryItem({
      ownerId: '11111111-1111-4111-8111-111111111111',
      sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
      payload: {
        title: 'a paper about Japan with a practical approach',
        url: 'https://noise.example/x',
        domain: 'noise.example',
        chromeBookmarkId: '1'
      }
    })
    const guide = createBookmarkMemoryItem({
      ownerId: '11111111-1111-4111-8111-111111111111',
      sourceLocalProfileId: '22222222-2222-4222-8222-222222222222',
      payload: {
        title: 'APA Formatting and Style Guide',
        url: 'https://owl.example/apa',
        domain: 'owl.example',
        chromeBookmarkId: '2'
      }
    })
    const dfPack = buildContentTermDocumentFrequency([noise, guide], ['apa'])
    expect(dfPack.termDocumentFrequency.get('apa')).toBe(1)
  })
})

describe('content-term-corroboration', () => {
  it('normalizeContentTermsForCorroboration 去空去重', () => {
    expect(normalizeContentTermsForCorroboration(['Retention', ' retention ', ''])).toEqual([
      'retention'
    ])
    expect(normalizeContentTermsForCorroboration([])).toEqual([])
  })

  it('standup 摘录对 retention 无佐证（真机失败例）', () => {
    expect(itemCorroboratesContentTerms(standupScrap, ['retention'])).toBe(false)
  })

  it('Zoom retention 标题/正文有佐证', () => {
    expect(itemCorroboratesContentTerms(retentionArticle, ['retention'])).toBe(true)
  })

  it('contentTerms 空 → 视为通过（不误伤约束邻域）', () => {
    expect(itemCorroboratesContentTerms(standupScrap, [])).toBe(true)
    expect(itemCorroboratesContentTerms(standupScrap, undefined)).toBe(true)
  })

  it('filterMatchesByContentTermCorroboration 剔除无佐证', () => {
    const matches: RecallMatch[] = [
      { item: standupScrap, score: 91, matchedFields: ['embedding', 'hybridRrf'] },
      { item: retentionArticle, score: 40, matchedFields: ['title'] }
    ]
    const filtered = filterMatchesByContentTermCorroboration(matches, ['retention'])
    expect(filtered).toHaveLength(1)
    expect(filtered[0]?.item.id).toBe(retentionArticle.id)
  })

  it('仅弱残留 → 佐证门关闭（与 Filter 有效词空同源）', () => {
    expect(normalizeContentTermsForCorroboration(['like', 'good', 'fun'])).toEqual([])
    // 有效词空：不误伤（门关闭）
    expect(itemCorroboratesContentTerms(standupScrap, ['like', 'good', 'fun'])).toBe(true)
  })

  it('有效内容词 + 弱残留：仅有效词可佐证', () => {
    expect(itemCorroboratesContentTerms(standupScrap, ['like', 'retention'])).toBe(false)
    expect(itemCorroboratesContentTerms(retentionArticle, ['like', 'retention'])).toBe(true)
    expect(normalizeContentTermsForCorroboration(['Like', 'retention'])).toEqual(['retention'])
  })

  it('弱 embedding 命中仅含 like 时，有有效词 retention 则剔除', () => {
    const filtered = filterMatchesByContentTermCorroboration(
      [
        { item: standupScrap, score: 91, matchedFields: ['embedding'] },
        { item: retentionArticle, score: 40, matchedFields: ['title'] }
      ],
      ['like', 'retention']
    )
    expect(filtered).toHaveLength(1)
    expect(filtered[0]?.item.id).toBe(retentionArticle.id)
  })

  it('shouldAttemptTimeSoftReopen：high + 有 contentTerms + 0 佐证 → true', () => {
    expect(shouldAttemptTimeSoftReopen(yesterdayHighParsed, 0)).toBe(true)
    expect(shouldAttemptTimeSoftReopen(yesterdayHighParsed, 1)).toBe(false)
    // type-only + 时间仍可 soft（C2）；无类型无内容则否
    expect(shouldAttemptTimeSoftReopen({ ...yesterdayHighParsed, contentTerms: [] }, 0)).toBe(true)
    expect(
      shouldAttemptTimeSoftReopen(
        { ...yesterdayHighParsed, contentTerms: [], objectTypes: undefined },
        0
      )
    ).toBe(false)
  })

  it('shouldAttemptTimeSoftReopen：刚存无 timeRange 仍可 soft', () => {
    const justSaved: ParsedRecallClue = {
      raw: 'just saved something about retention',
      behaviorHints: ['recently_saved'],
      contentTerms: ['retention'],
      confidence: 'medium'
    }
    expect(shouldAttemptTimeSoftReopen(justSaved, 0)).toBe(true)
  })

  it('parsedClueForTimeSoftReopen 强制 timeConfidence=low', () => {
    const soft = parsedClueForTimeSoftReopen(yesterdayHighParsed)
    expect(soft.timeConfidence).toBe('low')
    expect(soft.contentTerms).toEqual(['retention'])
    expect(soft.timeRange?.label).toBe('yesterday')
  })

  /**
   * 实验三修复（2026-09-20）：hybrid 路径佐证改为 soft penalty。
   * 未佐证候选 score 扣 HYBRID_CORROBORATION_SOFT_PENALTY，但保留在候选池。
   * 这是 hybrid-mode bypass 设计的关键：embedding 已独立验证，contentTerms 错误
   * 不应 hard-filter 正确候选。
   */
  it('softPenalize：未佐证项 score 扣 penalty 但保留在池中', () => {
    const matches: RecallMatch[] = [
      { item: standupScrap, score: 91, matchedFields: ['embedding', 'hybridRrf'] },
      { item: retentionArticle, score: 40, matchedFields: ['title'] }
    ]
    const penalized = softPenalizeMatchesByContentTermCorroboration(matches, ['retention'])
    // 关键：两个候选都在（不像 hard filter 会删 standupScrap）
    expect(penalized).toHaveLength(2)
    // retentionArticle 已佐证 → 原 score 不变
    const retention = penalized.find(p => p.item.id === retentionArticle.id)
    expect(retention?.score).toBe(40)
    // standupScrap 未佐证 → score 扣 penalty
    const standup = penalized.find(p => p.item.id === standupScrap.id)
    expect(standup?.score).toBe(91 - HYBRID_CORROBORATION_SOFT_PENALTY)
  })

  it('softPenalize：contentTerms 空 → 视为通过（不误伤）', () => {
    const matches: RecallMatch[] = [{ item: standupScrap, score: 50, matchedFields: ['title'] }]
    const penalized = softPenalizeMatchesByContentTermCorroboration(matches, [])
    expect(penalized).toHaveLength(1)
    expect(penalized[0]?.score).toBe(50) // penalty 不应用
  })

  it('softPenalize：score 已很低（≤ penalty）→ 扣后保持 ≥ 1（与 minScore 对齐）', () => {
    const item = { ...standupScrap, id: 'low-score-item' }
    const matches: RecallMatch[] = [{ item, score: 3, matchedFields: ['embedding'] }]
    const penalized = softPenalizeMatchesByContentTermCorroboration(matches, ['retention'])
    expect(penalized[0]?.score).toBe(1) // max(1, 3-8) = 1
  })

  it('softPenalize：所有候选均已佐证 → score 不变', () => {
    const matches: RecallMatch[] = [
      { item: retentionArticle, score: 50, matchedFields: ['title'] },
      { item: retentionArticle, score: 30, matchedFields: ['embedding'] } // 复用做"另一条"
    ]
    // 构造两个不同的佐证项：复用 retentionArticle 仅用于测 score 不变
    const penalized = softPenalizeMatchesByContentTermCorroboration(matches, ['retention'])
    expect(penalized.every(p => p.score === p.score)).toBe(true)
    expect(penalized[0]?.score).toBe(50)
    expect(penalized[1]?.score).toBe(30)
  })

  /**
   * 实验三验证：soft penalty 保留正确候选，hard filter 会丢失。
   * 对比测试：filterMatchesByContentTermCorroboration 与 softPenalize 的行为差异。
   */
  it('对比：hard filter 删错项 / soft penalty 保留（实验三 fix）', () => {
    const matches: RecallMatch[] = [
      // standupScrap 是语义相关但 contentTerms=["retention"] 不匹配的项
      { item: standupScrap, score: 91, matchedFields: ['embedding'] },
      { item: retentionArticle, score: 40, matchedFields: ['title'] }
    ]

    // Hard filter：contentTerms=["retention"]，standup 字段无 retention → 被删除
    const hardFiltered = filterMatchesByContentTermCorroboration(matches, ['retention'])
    expect(hardFiltered).toHaveLength(1)
    expect(hardFiltered[0]?.item.id).toBe(retentionArticle.id)

    // Soft penalty：保留两项，standup score 扣 penalty
    const softPenalized = softPenalizeMatchesByContentTermCorroboration(matches, ['retention'])
    expect(softPenalized).toHaveLength(2)
    const standup = softPenalized.find(p => p.item.id === standupScrap.id)
    expect(standup?.score).toBe(91 - HYBRID_CORROBORATION_SOFT_PENALTY)
    expect(standup?.score).toBeGreaterThan(retentionArticle.clues.openCount ?? 0) // 软排序而非硬删
  })
})

describe('bridgeTerms · retrievalContentTerms 跨语言佐证', () => {
  const intersectionObserverDoc = excerptItem({
    id: '33333333-3333-4333-8333-333333333333',
    selectedText:
      'The Intersection Observer API provides a way to asynchronously observe changes in the intersection of a target element with an ancestor.',
    pageTitle: 'Intersection Observer API - MDN',
    sourceUrl: 'https://developer.mozilla.org/en-US/docs/Web/API/Intersection_Observer_API'
  })

  const zhVisibilityDoc = excerptItem({
    id: '44444444-4444-4444-8444-444444444444',
    selectedText: '元素可见性异步观察接口用于监听目标与祖先的交叉变化。',
    pageTitle: '可见性观察接口文档',
    sourceUrl: 'https://example.com/zh/visibility-observer'
  })

  it('中文 contentTerms + 英文 bridgeTerms → 佐证英文条目通过', () => {
    const parsed: ParsedRecallClue = {
      raw: '那个讲元素可见性异步观察的接口文档',
      contentTerms: ['可见性', '异步', '观察', '接口'],
      bridgeTerms: ['visibility', 'asynchronous', 'observer', 'intersection'],
      confidence: 'medium'
    }
    const terms = retrievalContentTerms(parsed)
    expect(terms).toEqual(
      expect.arrayContaining(['可见性', 'asynchronous', 'observer', 'intersection'])
    )
    const content = normalizeContentTermsForCorroboration(parsed.contentTerms)
    const bridge = normalizeContentTermsForCorroboration(parsed.bridgeTerms)
    expect(
      itemCorroboratesContentTerms(intersectionObserverDoc, content, undefined, {
        bridgeTerms: bridge
      })
    ).toBe(true)
  })

  it('无 bridgeTerms 时同一英文条目不通过', () => {
    const parsed: ParsedRecallClue = {
      raw: '那个讲元素可见性异步观察的接口文档',
      contentTerms: ['可见性', '异步', '观察', '接口'],
      confidence: 'medium'
    }
    expect(
      itemCorroboratesContentTerms(
        intersectionObserverDoc,
        normalizeContentTermsForCorroboration(parsed.contentTerms)
      )
    ).toBe(false)
  })

  it('英文 contentTerms + 中文 bridgeTerms → 佐证中文条目通过（Hybrid soft 不罚）', () => {
    const parsed: ParsedRecallClue = {
      raw: 'async visibility observer interface docs',
      contentTerms: ['async', 'visibility', 'observer', 'interface'],
      bridgeTerms: ['异步', '可见性', '观察', '接口'],
      confidence: 'medium'
    }
    const content = normalizeContentTermsForCorroboration(parsed.contentTerms)
    const bridge = normalizeContentTermsForCorroboration(parsed.bridgeTerms)
    expect(
      itemCorroboratesContentTerms(zhVisibilityDoc, content, undefined, { bridgeTerms: bridge })
    ).toBe(true)
    const matches: RecallMatch[] = [
      { item: zhVisibilityDoc, score: 50, matchedFields: ['embedding'] }
    ]
    const soft = softPenalizeMatchesByContentTermCorroboration(matches, content, undefined, {
      bridgeTerms: bridge
    })
    expect(soft[0]?.score).toBe(50)
  })

  it('bridgeTerms 不影响弱残留剥离；展示侧不含 bridge', () => {
    const parsed: ParsedRecallClue = {
      raw: 'something fun about retention',
      contentTerms: ['like', 'fun', 'retention'],
      bridgeTerms: ['good', '保留'],
      confidence: 'low'
    }
    // 展示：仅 contentTerms，剥弱残留 → retention
    expect(effectiveContentTermsForRecall(parsed)).toEqual(['retention'])
    // 检索：content ∪ bridge，剥弱残留（good/like/fun 进 WEAK 表）→ retention + 保留
    expect(retrievalContentTerms(parsed)).toEqual(['retention', '保留'])
    expect(normalizeContentTermsForCorroboration(['like', 'good', 'fun', '保留'])).toEqual(['保留'])
  })
})

describe('佐证门 · url/domain 不吃 path 假命中（NEG-05）', () => {
  const bookmarkCtx = {
    ownerId,
    sourceLocalProfileId: profileId
  }

  const apaGuide = createBookmarkMemoryItem({
    ...bookmarkCtx,
    payload: {
      title: 'APA Formatting and Style Guide',
      url: 'https://owl.purdue.edu/owl/research_and_citation/apa_style/apa_formatting_and_style_guide/general_format.html',
      domain: 'owl.purdue.edu',
      chromeBookmarkId: 'apa-1'
    }
  })

  const slackHowTo = createBookmarkMemoryItem({
    ...bookmarkCtx,
    payload: {
      title: 'How to set a status and pause notifications',
      url: 'https://slack.com/help/articles/201527484-Set-a-status-and-pause-notifications',
      domain: 'slack.com',
      chromeBookmarkId: 'slack-1'
    }
  })

  it('bridge「research」仅撞 URL path → 不佐证；交付诚实空', () => {
    const parsed: ParsedRecallClue = {
      raw: '我收藏的讲南极科考站生活的长文',
      contentTerms: ['南极', '科考站', '生活'],
      bridgeTerms: ['antarctica', 'research', 'station', 'life'],
      confidence: 'medium'
    }
    const content = normalizeContentTermsForCorroboration(parsed.contentTerms)
    const bridge = normalizeContentTermsForCorroboration(parsed.bridgeTerms)
    expect(
      itemCorroboratesContentTerms(apaGuide, content, undefined, { bridgeTerms: bridge })
    ).toBe(false)
    const result = buildRecallResult(
      parsed.raw,
      [
        {
          item: apaGuide,
          score: RECALL_TOP_PICK_MIN_SCORE + 7,
          matchedFields: ['embedding', 'url', 'hybridRrf']
        }
      ],
      { contentTerms: content, bridgeTerms: bridge }
    )
    expect(result.outcome).toBe('no_match')
    expect(result.topPick).toBeNull()
  })

  it('品牌词 slack 对齐 domain 标签仍可通过', () => {
    expect(itemCorroboratesContentTerms(slackHowTo, ['slack'])).toBe(true)
  })

  /**
   * 桥接假命中（2026-12-18 真机）：「黑洞信息悖论」→ LLM bridge「blackout」
   * 撞上 HR 书签标题 blackout dates；单桥接子串不得撑过佐证门 / 确定卡。
   * 机制测：禁止对黑洞/blackout 特例。
   */
  it('单桥接词撞标题子串、无第二证据 → 不佐证；交付诚实空', () => {
    const blackoutHr = createBookmarkMemoryItem({
      ...bookmarkCtx,
      payload: {
        title: 'PTO request windows and blackout dates',
        url: 'https://hr.example.com/pto/blackout-windows',
        domain: 'hr.example.com',
        chromeBookmarkId: 'pto-blackout-1'
      }
    })
    const contentTerms = normalizeContentTermsForCorroboration(['黑洞', '信息', '悖论'])
    const bridgeTerms = normalizeContentTermsForCorroboration([
      'blackhole',
      'blackout',
      'information',
      'paradox'
    ])
    expect(itemCorroboratesContentTerms(blackoutHr, contentTerms, undefined, { bridgeTerms })).toBe(
      false
    )

    const result = buildRecallResult(
      '黑洞信息悖论',
      [
        {
          item: blackoutHr,
          score: RECALL_TOP_PICK_MIN_SCORE + 12,
          matchedFields: ['title', 'url', 'embedding', 'hybridRrf']
        }
      ],
      { contentTerms, bridgeTerms }
    )
    expect(result.outcome).toBe('no_match')
    expect(result.topPick).toBeNull()
  })

  it('桥接 + 第二独立词面证据 → 仍佐证并通过交付', () => {
    const paradoxDoc = createBookmarkMemoryItem({
      ...bookmarkCtx,
      payload: {
        title: 'Black hole information paradox — a short primer',
        url: 'https://physics.example.com/black-hole-information-paradox',
        domain: 'physics.example.com',
        chromeBookmarkId: 'bh-paradox-1'
      }
    })
    const contentTerms = normalizeContentTermsForCorroboration(['黑洞', '信息', '悖论'])
    const bridgeTerms = normalizeContentTermsForCorroboration([
      'blackhole',
      'blackout',
      'information',
      'paradox'
    ])
    // 标题含 black + hole 形态 / information / paradox 等多桥接词 → 第二证据成立
    expect(itemCorroboratesContentTerms(paradoxDoc, contentTerms, undefined, { bridgeTerms })).toBe(
      true
    )

    const result = buildRecallResult(
      '黑洞信息悖论',
      [
        {
          item: paradoxDoc,
          score: RECALL_TOP_PICK_MIN_SCORE + 12,
          matchedFields: ['title', 'embedding']
        }
      ],
      { contentTerms, bridgeTerms }
    )
    expect(result.outcome).toBe('top_pick')
    expect(result.topPick?.item.id).toBe(paradoxDoc.id)
  })

  it('单桥接 + 调用方声明强语义 → 可作为第二证据放行', () => {
    const blackoutHr = createBookmarkMemoryItem({
      ...bookmarkCtx,
      payload: {
        title: 'Company blackout calendar',
        url: 'https://hr.example.com/calendar',
        domain: 'hr.example.com',
        chromeBookmarkId: 'pto-blackout-2'
      }
    })
    const contentTerms = normalizeContentTermsForCorroboration(['黑洞'])
    const bridgeTerms = normalizeContentTermsForCorroboration(['blackout'])
    expect(itemCorroboratesContentTerms(blackoutHr, contentTerms, undefined, { bridgeTerms })).toBe(
      false
    )
    expect(
      itemCorroboratesContentTerms(blackoutHr, contentTerms, undefined, {
        bridgeTerms,
        strongSemantic: true
      })
    ).toBe(true)
  })

  it('状态文：卡字段不含 contentTerms → filter 为空', () => {
    const filtered = filterContentTermsAppearingOnMatches(
      ['南极', '科考站', '生活'],
      [
        {
          item: apaGuide,
          score: 20,
          matchedFields: ['embedding', 'url', 'hybridRrf']
        }
      ]
    )
    expect(filtered).toEqual([])
  })

  it('状态文：标题含词 → 保留可声称措辞', () => {
    const filtered = filterContentTermsAppearingOnMatches(
      ['status', 'pause', 'notifications'],
      [{ item: slackHowTo, score: 34, matchedFields: ['title'] }]
    )
    expect(filtered.sort()).toEqual(['notifications', 'pause', 'status'])
  })
})

describe('佐证门 · bridge≥1 + 类型命中（第四条放行）', () => {
  const bookmarkCtx = {
    ownerId,
    sourceLocalProfileId: profileId
  }

  /** 中性夹具：主题词不进实现条件；类型命中用 tag stub。 */
  const topicVideo = createBookmarkMemoryItem({
    ...bookmarkCtx,
    payload: {
      title: 'Intro to Alpha Topic Series',
      url: 'https://learn.example.com/watch/alpha-topic-01',
      domain: 'learn.example.com',
      chromeBookmarkId: 'alpha-topic-vid-1'
    },
    clues: {
      title: 'Intro to Alpha Topic Series',
      textExcerpt: 'A short primer on alpha topic fundamentals.',
      keywords: [],
      entities: [],
      tags: ['video'],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0
    }
  })

  const unrelatedArticle = createBookmarkMemoryItem({
    ...bookmarkCtx,
    payload: {
      title: 'Office calendars and leave policy',
      url: 'https://hr.example.com/leave-policy',
      domain: 'hr.example.com',
      chromeBookmarkId: 'hr-leave-1'
    },
    clues: {
      title: 'Office calendars and leave policy',
      textExcerpt: 'How leave windows work.',
      keywords: [],
      entities: [],
      tags: ['article'],
      openCount: 0,
      settledCount: 0,
      dismissCount: 0
    }
  })

  const contentTerms = normalizeContentTermsForCorroboration(['主题词甲'])
  const bridgeTerms = normalizeContentTermsForCorroboration(['alpha'])
  /** 标签含 slug 即命中；模拟既有类型判定，禁止学科词硬编码。 */
  const matchByTag = (item: MemoryItem, objectType: RecallObjectType): boolean =>
    item.clues.tags.some(tag => tag.toLowerCase() === objectType)

  const typeHitOpts = {
    bridgeTerms,
    objectTypes: ['video'] as const satisfies readonly RecallObjectType[],
    matchesObjectType: matchByTag
  }

  it('A-02 形态：content 0、bridge 1、低于 strong、类型命中 → 入池可过，但弱佐证零出卡', () => {
    // 不变量①：仅 bridge+类型 = 弱佐证 → 可入池，出卡须强佐证（非 need_a_clue 弱卡档）
    expect(itemCorroboratesContentTerms(topicVideo, contentTerms, undefined, typeHitOpts)).toBe(
      true
    )
    const result = buildRecallResult(
      '找个讲主题词甲的视频看看',
      [
        {
          item: topicVideo,
          score: RECALL_TOP_PICK_MIN_SCORE + 8,
          matchedFields: ['embedding', 'title']
        }
      ],
      {
        contentTerms,
        bridgeTerms,
        objectTypes: ['video'],
        matchesObjectType: matchByTag
      }
    )
    expect(result.outcome).toBe('no_match')
    expect(result.topPick).toBeNull()
    expect(result.alsoPossible).toEqual([])
  })

  it('类型不命中 → 不放行', () => {
    expect(
      itemCorroboratesContentTerms(topicVideo, contentTerms, undefined, {
        bridgeTerms,
        objectTypes: ['song'],
        matchesObjectType: matchByTag
      })
    ).toBe(false)
  })

  it('无类型约束 → 不放行（防无约束当命中）', () => {
    expect(
      itemCorroboratesContentTerms(topicVideo, contentTerms, undefined, {
        bridgeTerms,
        matchesObjectType: matchByTag
      })
    ).toBe(false)
    expect(
      itemCorroboratesContentTerms(topicVideo, contentTerms, undefined, {
        bridgeTerms,
        objectTypes: [],
        matchesObjectType: matchByTag
      })
    ).toBe(false)
  })

  it('bridge=0 + 类型命中 + 低于 strong/纯语义 → 不放行', () => {
    expect(
      itemCorroboratesContentTerms(topicVideo, contentTerms, undefined, {
        objectTypes: ['video'],
        matchesObjectType: matchByTag
      })
    ).toBe(false)
  })

  it('负例误伤 0：类型命中但 bridge0；以及 bridge1 但类型不命中', () => {
    expect(
      itemCorroboratesContentTerms(unrelatedArticle, contentTerms, undefined, {
        objectTypes: ['article'],
        matchesObjectType: matchByTag
      })
    ).toBe(false)
    expect(
      itemCorroboratesContentTerms(unrelatedArticle, contentTerms, undefined, {
        bridgeTerms,
        objectTypes: ['video'],
        matchesObjectType: matchByTag
      })
    ).toBe(false)
    const filtered = filterMatchesByContentTermCorroboration(
      [
        { item: unrelatedArticle, score: 40, matchedFields: ['embedding'] },
        {
          item: topicVideo,
          score: 30,
          matchedFields: ['embedding']
          // bridge 命中 alpha 在标题；类型 video
        }
      ],
      contentTerms,
      undefined,
      typeHitOpts
    )
    expect(filtered.map(m => m.item.id)).toEqual([topicVideo.id])
  })

  it('既有三条路径不回归：content≥1 / bridge≥2 / bridge1+strong', () => {
    expect(itemCorroboratesContentTerms(topicVideo, ['alpha'])).toBe(true)
    expect(
      itemCorroboratesContentTerms(topicVideo, contentTerms, undefined, {
        bridgeTerms: ['alpha', 'intro']
      })
    ).toBe(true)
    expect(
      itemCorroboratesContentTerms(topicVideo, contentTerms, undefined, {
        bridgeTerms,
        strongSemantic: true
      })
    ).toBe(true)
  })

  it('阈值常量未变：strong 0.48 / 纯语义 0.60', () => {
    expect(HYBRID_STRONG_SEMANTIC_MIN_COSINE).toBe(0.48)
    expect(HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE).toBe(0.6)
  })

  it('可观测：桥接+强语义放行时记录显示佐证过（deliveryPath=corroborated）', () => {
    const candidates: RecallMatch[] = [
      { item: topicVideo, score: 40, matchedFields: ['embedding'] }
    ]
    // 弱佐证（仅 bridge+类型）零出卡；出卡须 bridge+强语义（或其它强路径）
    const strongIds = new Set([topicVideo.id])
    const result = buildRecallResult('找个讲主题词甲的视频看看', candidates, {
      contentTerms,
      bridgeTerms,
      objectTypes: ['video'],
      matchesObjectType: matchByTag,
      strongSemanticItemIds: strongIds,
      semanticSimilarityById: new Map([[topicVideo.id, 0.4801]])
    })
    expect(result.outcome).not.toBe('no_match')
    const snapshot = buildBridgeCorroborationObsSnapshot({
      contentTerms,
      bridgeTerms,
      candidates,
      result,
      objectTypes: ['video'],
      matchesObjectType: matchByTag,
      strongSemanticItemIds: strongIds,
      semanticSimilarityById: new Map([[topicVideo.id, 0.4801]])
    })
    expect(snapshot.candidates[0]?.corroborated).toBe(true)
    expect(snapshot.candidates[0]?.deliveryPath).toBe('corroborated')
    expect(snapshot.candidates[0]?.bridgeHitCount).toBe(1)
    expect(snapshot.candidates[0]?.strongSemantic).toBe(true)
    const counts = aggregateBridgeCorroborationCounts(snapshot)
    expect(counts.corroboratedDeliveryCount).toBe(1)
    expect(counts.pureSemanticDeliveryCount).toBe(0)
    expect(JSON.stringify(counts)).not.toContain('主题词甲')
  })
})

describe('mixed-absence-host-bridge · 68/5000 对偶', () => {
  const NOW = '2026-12-28T00:00:00.000Z'

  function bookmark(input: { id: string; title: string; url: string }): MemoryItem {
    const item = createBookmarkMemoryItem({
      ownerId,
      sourceLocalProfileId: profileId,
      now: () => NOW,
      payload: { title: input.title, url: input.url }
    })
    return {
      ...item,
      id: input.id,
      clues: { ...item.clues, title: input.title }
    }
  }

  function excerpt(input: { id: string; title: string; text: string; url?: string }): MemoryItem {
    return excerptItem({
      id: input.id,
      pageTitle: input.title,
      selectedText: input.text,
      sourceUrl: input.url ?? `https://example.com/${input.id}`
    })
  }

  const fillers = (offset: number, count: number) =>
    Array.from({ length: count }, (_, i) =>
      bookmark({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${(offset + i).toString(16).padStart(12, '0')}`,
        title: `corpus filler ${offset + i}`,
        url: `https://example.com/fill-hb-${offset + i}`
      })
    )

  function runDual(
    nDoc: number,
    target: MemoryItem,
    contentTerms: string[],
    bridgeTerms: string[],
    extras: MemoryItem[] = [],
    opts?: { strongSemantic?: boolean }
  ) {
    const corpus = [...fillers(0x2800, Math.max(0, nDoc - 1 - extras.length)), ...extras, target]
    expect(corpus.length).toBe(nDoc)
    const dfPack = buildContentTermDocumentFrequency(corpus, contentTerms, bridgeTerms)
    const distinctivenessOpts = {
      termDocumentFrequency: dfPack.termDocumentFrequency,
      corpusDocumentCount: dfPack.corpusDocumentCount
    }
    const corroborationOpts = {
      bridgeTerms,
      ...distinctivenessOpts,
      ...(opts?.strongSemantic ? { strongSemanticItemIds: new Set([target.id]) } : {})
    }
    return {
      dfPack,
      distinctivenessOpts,
      strong: resolveStrongDeliveryGateOutcome(target, contentTerms, undefined, corroborationOpts),
      allAbsent: allDistinctiveContentTermsAbsentInCorpus(contentTerms, distinctivenessOpts),
      meta: computeDistinctiveContentMeta(contentTerms, distinctivenessOpts),
      bridgeMeta: computeDistinctiveContentMeta(bridgeTerms, distinctivenessOpts),
      suppress: shouldSuppressMixedAbsenceBridgeElevation(
        target,
        contentTerms,
        distinctivenessOpts
      ),
      scarceScript: findMixedScriptScarcePresentFullyAbsentOthers(
        contentTerms,
        distinctivenessOpts
      ),
      hostBridgeHits: countDistinctiveBridgeCompactHitsWithHostBonus(target, bridgeTerms, {
        ...distinctivenessOpts,
        contentTerms,
        suppressMixedAbsenceElevation: shouldSuppressMixedAbsenceBridgeElevation(
          target,
          contentTerms,
          distinctivenessOpts
        )
      }),
      minBridgeHits: minDistinctiveBridgeCompactHitsForStrongDelivery(bridgeTerms, {
        ...distinctivenessOpts,
        contentAbsentDistinctiveCount: computeDistinctiveContentMeta(
          contentTerms,
          distinctivenessOpts
        ).absentDistinctiveCount,
        allContentDistinctiveAbsent: allDistinctiveContentTermsAbsentInCorpus(
          contentTerms,
          distinctivenessOpts
        ),
        suppressMixedAbsenceElevation: shouldSuppressMixedAbsenceBridgeElevation(
          target,
          contentTerms,
          distinctivenessOpts
        )
      })
    }
  }

  it('原文品牌 host + 单标题桥救回：S 桶稀缺 host +1 → bridgeCompact=2', () => {
    const contentTerms = ['stripe', '支付', '退款']
    const bridgeTerms = ['payment', 'refund', 'checkout']
    const stripeNoise = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2801',
      title: 'Stripe API changelog mirror',
      url: 'https://docs.example.com/stripe-mirror'
    })
    const target = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2802',
      title: 'Payment integration notes',
      url: 'https://stripe.com/docs/payments'
    })
    for (const nDoc of [68, 5000] as const) {
      const row = runDual(nDoc, target, contentTerms, bridgeTerms, [stripeNoise])
      expect(row.scarceScript, `nDoc=${nDoc}`).toBe('latin')
      expect(row.suppress, `nDoc=${nDoc}`).toBe(true)
      expect(row.allAbsent).toBe(false)
      expect(row.meta.absentDistinctiveCount).toBeGreaterThanOrEqual(1)
      expect(row.bridgeMeta.absentDistinctiveCount).toBeGreaterThanOrEqual(2)
      expect(row.bridgeMeta.distinctiveTotalCount).toBeGreaterThanOrEqual(3)
      const elevated = minDistinctiveBridgeCompactHitsForStrongDelivery(bridgeTerms, {
        ...row.distinctivenessOpts,
        contentAbsentDistinctiveCount: row.meta.absentDistinctiveCount,
        allContentDistinctiveAbsent: false,
        suppressMixedAbsenceElevation: false
      })
      expect(elevated, `nDoc=${nDoc} elevated`).toBeGreaterThanOrEqual(3)
      expect(row.minBridgeHits, `nDoc=${nDoc} suppressed`).toBe(2)
      expect(row.hostBridgeHits, `nDoc=${nDoc}`).toBe(2)
      expect(row.strong.pass, `nDoc=${nDoc}`).toBe(true)
      expect(row.strong.gateOutcome).toBe('pass_strong_bridge_dual_compact')
      const stripeDf = row.dfPack.termDocumentFrequency.get('stripe') ?? 0
      expect(stripeDf).toBeGreaterThan(0)
      expect(stripeDf / nDoc).toBeLessThanOrEqual(0.1)
    }
  })

  it('Fix2A：host 稀缺桥 + 单标题桥 → bridgeCompact=2；无标题桥恒 0', () => {
    const contentTerms = ['健身房', '计划']
    const bridgeTerms = ['stripe', 'payment', 'refund']
    const planNoise = Array.from({ length: 4 }, (_, i) =>
      bookmark({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${(0x2810 + i).toString(16).padStart(12, '0')}`,
        title: `训练计划模板 ${i}`,
        url: `https://example.com/plan-hb-${i}`
      })
    )
    const withTitle = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2818',
      title: 'Payment checkout sketch',
      url: 'https://stripe.com/docs/checkout'
    })
    const hostOnly = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2819',
      title: 'Neutral ops page',
      url: 'https://stripe.com/docs/orphan'
    })
    for (const nDoc of [68, 5000] as const) {
      const pos = runDual(nDoc, withTitle, contentTerms, bridgeTerms, planNoise)
      expect(pos.meta.absentDistinctiveCount, `nDoc=${nDoc}`).toBeGreaterThanOrEqual(1)
      expect(pos.hostBridgeHits, `nDoc=${nDoc}`).toBe(2)
      expect(pos.strong.pass, `nDoc=${nDoc}`).toBe(true)
      expect(pos.strong.gateOutcome).toBe('pass_strong_bridge_dual_compact')
      const paymentDf = pos.dfPack.termDocumentFrequency.get('payment') ?? 0
      const stripeDf = pos.dfPack.termDocumentFrequency.get('stripe') ?? 0
      expect(paymentDf / nDoc).toBeLessThanOrEqual(0.1)
      expect(stripeDf / nDoc).toBeLessThanOrEqual(0.1)

      const neg = runDual(nDoc, hostOnly, contentTerms, bridgeTerms, planNoise)
      expect(neg.hostBridgeHits, `nDoc=${nDoc} host-only`).toBe(0)
      expect(neg.strong.pass, `nDoc=${nDoc} host-only`).toBe(false)
    }
  })

  it('同站无关页：titleHits=0 仍拦（host  alone 不救）', () => {
    const contentTerms = ['stripe', '支付', '退款']
    const bridgeTerms = ['payment', 'refund', 'checkout']
    const stripeNoise = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2820',
      title: 'Stripe API changelog mirror',
      url: 'https://docs.example.com/stripe-mirror-b'
    })
    const unrelated = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2821',
      title: 'Careers and benefits overview',
      url: 'https://stripe.com/jobs'
    })
    for (const nDoc of [68, 5000] as const) {
      const row = runDual(nDoc, unrelated, contentTerms, bridgeTerms, [stripeNoise], {
        strongSemantic: true
      })
      expect(row.suppress, `nDoc=${nDoc}`).toBe(true)
      expect(row.hostBridgeHits, `nDoc=${nDoc} titleHits0`).toBe(0)
      expect(row.strong.pass, `nDoc=${nDoc}`).toBe(false)
      expect([
        'drop_weak_bridge_absent_multi',
        'drop_weak_content_compact',
        'drop_weak_content_note_only',
        'drop_not_corroborated'
      ]).toContain(row.strong.gateOutcome)
    }
  })

  it('NEG-07 / XN-27 / S2 / S4 负例零退化', () => {
    for (const nDoc of [68, 5000] as const) {
      // NEG-07：五核仅中伴随词
      const neg07 = excerpt({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2830',
        title: '办公室日常随记',
        text: '今天计划安排与训练节奏'
      })
      const neg07Row = runDual(
        nDoc,
        neg07,
        ['健身房', '力量训练', '深蹲', '硬拉', '卧推'],
        [],
        [
          bookmark({
            id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2831',
            title: '训练计划周记',
            url: 'https://example.com/neg07-plan'
          })
        ]
      )
      expect(neg07Row.strong.pass, `NEG-07 nDoc=${nDoc}`).toBe(false)

      // XN-27：混合缺席 + 单桥标题 + 强语义 → 仍拦
      const xn27 = excerpt({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2832',
        title: 'Wall sits tip',
        text: 'Office'
      })
      const xn27Row = runDual(
        nDoc,
        xn27,
        ['健身房', '力量训练', '计划'],
        ['gym', 'strength', 'plan'],
        [
          bookmark({
            id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2833',
            title: '训练计划模板',
            url: 'https://example.com/xn27-plan'
          })
        ],
        { strongSemantic: true }
      )
      expect(xn27Row.allAbsent).toBe(false)
      expect(xn27Row.suppress).toBe(false)
      expect(xn27Row.strong.pass, `XN-27 nDoc=${nDoc}`).toBe(false)

      // S2：高 df web 同胞负例（稀缺 webrtc 在库但不命中）
      const webNoiseCount = Math.max(12, Math.ceil(nDoc * 0.15))
      const webNoise = Array.from({ length: webNoiseCount }, (_, i) =>
        bookmark({
          id: `bbbbbbbb-bbbb-4bbb-8bbb-${i.toString(16).padStart(12, '0')}`,
          title: `Web portal tips ${i}`,
          url: `https://example.com/web-hb-${nDoc}-${i}`
        })
      )
      const webrtcNoise = bookmark({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2834',
        title: 'WebRTC protocol overview',
        url: 'https://webrtc.example.com/overview-hb'
      })
      const webDoc = bookmark({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2835',
        title: 'Web portal tips home',
        url: 'https://example.com/web-home-hb'
      })
      const s2 = runDual(nDoc, webDoc, ['webrtc', 'web', '实时'], [], [...webNoise, webrtcNoise])
      expect(s2.strong.pass, `S2 nDoc=${nDoc}`).toBe(false)

      // S4：summary 凑桥
      const s4 = excerpt({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2836',
        title: 'Neutral page title',
        text: 'Body without bridge in title.'
      })
      s4.clues.summary = 'office ergonomics plan sketch'
      const s4Row = runDual(
        nDoc,
        s4,
        ['健身房', '力量训练'],
        ['plan'],
        [
          bookmark({
            id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2837',
            title: '训练计划模板',
            url: 'https://example.com/s4-plan'
          })
        ],
        { strongSemantic: true }
      )
      expect(s4Row.strong.pass, `S4 nDoc=${nDoc}`).toBe(false)
    }
  })
})
