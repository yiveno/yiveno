/**
 * 交付门三不变量（recall-delivery-gate-excerpt-type 二）：
 * ① 弱佐证零出卡（need_a_clue ≠ 弱卡档；须强佐证或纯语义 ≥0.60）
 * ② 类型代选：书签优先；auto_extract 不占首；摘录须显式 type tag；无合格 → 诚实空
 * ③ 补位后交付总数：首屏 PAGE_SIZE · 展开 ≤ MAX_VISIBLE
 */
import { describe, expect, it } from 'vitest'

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  RECALL_RESULT_MAX_VISIBLE_DOM,
  RECALL_RESULT_PAGE_SIZE,
  buildRecallResult
} from '@/core/recall/build-recall-result'
import {
  allDistinctiveContentTermsAbsentInCorpus,
  buildContentTermDocumentFrequency,
  computeDistinctiveContentMeta,
  contentTermIdf,
  minDistinctiveBridgeCompactHitsForStrongDelivery,
  minDistinctiveCompactHitsForStrongDelivery,
  shouldApplyContentCoverageStrongGate,
  CONTENT_TERM_HIGH_DF_COVERAGE_MAX,
  CONTENT_TERM_HIGH_DF_MIN_CORPUS,
  itemCorroboratesContentTerms,
  itemHasStrongDeliveryCorroboration,
  itemPassesCorroboratedLowCosineDeliveryExemption,
  longBodyExactMultiContentPhraseHit,
  resolveLowCosCorroboratedDeliveryGateOutcome,
  resolveStrongDeliveryGateOutcome,
  selectDistinctiveContentTerms
} from '@/core/recall/content-term-corroboration'
import { buildClueEmbeddingText } from '@/core/recall/build-clue-embedding-text'
import { inferPreferenceOperatorFromClue } from '@/core/recall/understand/infer-preference-operator-from-clue'
import {
  detectObjectTypesFromText,
  enrichMemoryClues,
  mergeEnrichmentIntoMemoryItem,
  scrubMemoryItemsForPersist
} from '@/core/memory/enrich-memory-clues'
import { MEMORY_ENRICHMENT_BACKFILL_VERSION } from '@/core/memory/memory-enrichment-backfill'
import { mergeMemoryClueEnrichment } from '@/core/memory/merge-memory-clue-enrichment'
import { serializeFitCandidateText } from '@/core/recall/adjudicate/serialize-adjudicate-candidate'
import { shouldTriggerSane } from '@/core/recall/sane/should-trigger-sane'
import { HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE } from '@/core/recall/hybrid-fusion'
import { RECALL_TOP_PICK_MIN_SCORE } from '@/core/recall/keyword-filter'
import {
  memoryItemMatchesObjectType,
  memoryItemMatchesObjectTypeForHardGate,
  recallByKeywordWithParsedClue
} from '@/core/recall/orchestrate-keyword-recall'
import { isObjectTypeHedged } from '@/core/recall/hedged-soft-gate'
import {
  clueImpliesSongObjectType,
  parseRecallClue,
  reinforceSongObjectType
} from '@/core/recall/parse-recall-clue'
import type { RecallMatch } from '@/core/recall/recall-result'
import { applySaneFusionToResult } from '@/core/recall/sane/apply-sane-fusion-to-result'
import { SANE_FUSION_TOP_K } from '@/core/recall/sane/fuse-sane-ranking'
import { groundObjectTypes } from '@/core/recall/understand/ground-llm-parse-slots'
import { mapLlmProposalToParsedClue } from '@/core/recall/understand/map-llm-proposal-to-parsed'

const OWNER = '11111111-1111-4111-8111-111111111111'
const PROFILE = '22222222-2222-4222-8222-222222222222'
const NOW = '2026-12-22T00:00:00.000Z'
const NOW_MS = Date.parse(NOW)

function bookmark(input: {
  id: string
  title: string
  url: string
  tags?: string[]
  summary?: string
  /** 脏 song tag 负例：不注入媒体实证 summary */
  dirtySongTag?: boolean
}): MemoryItem {
  const item = createBookmarkMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    now: () => NOW,
    payload: { title: input.title, url: input.url }
  })
  const tags = input.tags ?? []
  const summary =
    input.summary ??
    (!input.dirtySongTag && tags.some(tag => tag.trim().toLowerCase() === 'song')
      ? '听歌曲目'
      : undefined)
  return {
    ...item,
    id: input.id,
    clues: {
      ...item.clues,
      title: input.title,
      tags,
      ...(summary ? { summary } : {})
    }
  }
}

function excerpt(input: {
  id: string
  title: string
  text: string
  tags?: string[]
  summary?: string
  dirtySongTag?: boolean
}): MemoryItem {
  const item = createTextExcerptMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    now: () => NOW,
    payload: {
      selectedText: input.text,
      sourceUrl: `https://example.com/${input.id}`,
      pageTitle: input.title,
      domain: 'example.com'
    },
    captureEntry: 'context_menu'
  })
  const tags = input.tags ?? []
  const summary =
    input.summary ??
    (!input.dirtySongTag && tags.some(tag => tag.trim().toLowerCase() === 'song')
      ? '听歌曲目'
      : undefined)
  return {
    ...item,
    id: input.id,
    clues: {
      ...item.clues,
      title: input.title,
      textExcerpt: input.text,
      tags,
      ...(summary ? { summary } : {})
    }
  }
}

function rankedIds(result: { topPick: RecallMatch | null; alsoPossible: RecallMatch[] }): string[] {
  return [
    ...(result.topPick ? [result.topPick.item.id] : []),
    ...result.alsoPossible.map(m => m.item.id)
  ]
}

describe('交付门不变量① · 弱佐证零出卡', () => {
  it('负例：长摘录仅正文单词撞中 → 零出卡（非 need_a_clue 弱卡）', () => {
    // 主题「南极科考」库内无专条；长摘录偶然单点撞词，不得以任何档位出卡
    const near = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0001',
      title: 'Weekend travel notes',
      // 故意 >160 字：长正文单 content 撞中 = 弱佐证
      text: [
        'A long diary about packing lists, weather apps, museum tickets, and weekend plans. ',
        'Someone mentioned 南极 in a footnote while describing a documentary on nature channels. ',
        'The rest of the page is about grocery shopping, laundry, and unrelated hobbies only.'
      ].join('')
    })
    const matches: RecallMatch[] = [
      { item: near, score: RECALL_TOP_PICK_MIN_SCORE + 12, matchedFields: ['textExcerpt'] }
    ]
    const result = buildRecallResult('南极科考站长文', matches, {
      contentTerms: ['南极']
    })
    expect(result.outcome).toBe('no_match')
    expect(rankedIds(result)).toEqual([])
  })

  it('负例 NEG-13 同形态：单 bridge + 类型弱票 → 零出卡（纪录片桥接不得抬异主题）', () => {
    // 线索主题「梯田」缺席；仅 bridge「documentary」+ video 类型命中 SpaceX 片 → 弱佐证
    const spacexDoc = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0003',
      title: 'SpaceX documentary',
      url: 'https://www.youtube.com/watch?v=spacex-doc',
      tags: ['video']
    })
    const matches: RecallMatch[] = [
      {
        item: spacexDoc,
        score: RECALL_TOP_PICK_MIN_SCORE + 10,
        matchedFields: ['title']
      }
    ]
    const result = buildRecallResult('梯田纪录片', matches, {
      contentTerms: ['梯田'],
      bridgeTerms: ['documentary'],
      objectTypes: ['video'],
      matchesObjectType: memoryItemMatchesObjectType,
      matchesObjectTypeForHardGate: memoryItemMatchesObjectType,
      typeAnchor: 'video',
      typeHardGateApplied: true
    })
    expect(result.outcome).toBe('no_match')
    expect(rankedIds(result)).toEqual([])
  })

  it('正例不误伤：精确标题命中仍 top_pick', () => {
    const hit = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0002',
      title: 'Linear Algebra Crash Course',
      url: 'https://www.youtube.com/watch?v=exact-title-ok'
    })
    const matches: RecallMatch[] = [
      { item: hit, score: RECALL_TOP_PICK_MIN_SCORE + 10, matchedFields: ['title'] }
    ]
    const result = buildRecallResult('linear algebra video', matches, {
      contentTerms: ['linear', 'algebra']
    })
    expect(result.outcome).toBe('top_pick')
    expect(result.topPick?.item.id).toBe(hit.id)
  })
})

describe('交付门不变量② · 类型代选占首与合格门', () => {
  it('歌曲 clue + 库内词面相关摘录（无歌曲证据）：诚实空，摘录不得占位', () => {
    // 正文故意不含 歌曲/音乐/song 等类型词面；仅主题词相关 → 不得靠长正文冒充 song
    const lyricNote = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0010',
      title: '心情随笔',
      text: '听着五月天想起往事，其实这篇只是心情摘录。悲伤情绪与回忆，不是曲目条目。'
    })
    const sadEssay = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0011',
      title: '关于悲伤',
      text: '一篇讨论悲伤情绪与失恋的长文，与曲目库无关。'
    })
    expect(memoryItemMatchesObjectType(lyricNote, 'song')).toBe(false)
    expect(memoryItemMatchesObjectType(sadEssay, 'song')).toBe(false)
    const clue = '悲伤的歌曲'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    expect(parsed.typeAnchor).toBe('song')
    const result = recallByKeywordWithParsedClue([lyricNote, sadEssay], clue, {
      nowMs: NOW_MS,
      parsed
    })
    expect(rankedIds(result)).toEqual([])
    expect(result.outcome).toBe('no_match')
  })

  it('正例不误伤：歌曲真命中仍交付 song', () => {
    const song = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0012',
      title: '温柔 - 五月天',
      url: 'https://music.163.com/song?id=186016',
      tags: ['song']
    })
    const noise = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0013',
      title: '演唱会见闻',
      text: '昨晚听了五月天的歌，写点观后感，不是曲目条目。'
    })
    const clue = '五月天的歌'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    const result = recallByKeywordWithParsedClue([song, noise], clue, {
      nowMs: NOW_MS,
      parsed
    })
    const ids = rankedIds(result)
    expect(ids.length).toBeGreaterThan(0)
    expect(ids).toContain(song.id)
    expect(ids).not.toContain(noise.id)
    for (const id of ids) {
      const item = id === song.id ? song : noise
      expect(memoryItemMatchesObjectType(item, 'song')).toBe(true)
    }
  })

  it('类型代选：书签优先于 auto_extract；无 tag 歌曲页摘录不得占首/单独出卡', () => {
    const songBm = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0016',
      title: '温柔 - 五月天',
      url: 'https://music.example.org/song/wenrou',
      tags: ['song']
    })
    // 页名含「歌曲」表面可过硬门，但 tags 无 song（enrichment 事实）→ 不合格交付
    const pageExcerpt = createTextExcerptMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => NOW,
      payload: {
        selectedText: '歌词片段一二三四',
        sourceUrl: 'https://music.example.org/song/wenrou',
        pageTitle: '温柔 - 五月天（歌曲页）',
        domain: 'music.example.org',
        origin: 'auto_extract'
      },
      captureEntry: 'context_menu'
    })
    const autoExtract = {
      ...pageExcerpt,
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0017',
      clues: { ...pageExcerpt.clues, tags: [], title: pageExcerpt.payload.pageTitle }
    }
    const clue = '五月天的歌'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    const both = recallByKeywordWithParsedClue([autoExtract, songBm], clue, {
      nowMs: NOW_MS,
      parsed
    })
    const bothIds = rankedIds(both)
    expect(bothIds[0]).toBe(songBm.id)
    expect(bothIds).not.toContain(autoExtract.id)

    const onlyAuto = recallByKeywordWithParsedClue([autoExtract], clue, {
      nowMs: NOW_MS,
      parsed
    })
    expect(rankedIds(onlyAuto)).toEqual([])
    expect(onlyAuto.outcome).toBe('no_match')
  })

  it('视频 clue：类型不符摘录不得占位', () => {
    const article = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0014',
      title: '学习方法笔记',
      text: '高效学习方法视频观后整理：番茄钟、间隔重复。正文很长但条目是摘录不是视频。'
    })
    const video = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0015',
      title: '学习方法精讲',
      url: 'https://www.youtube.com/watch?v=study-method',
      tags: ['video']
    })
    const clue = '学习方法视频'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    expect(parsed.typeAnchor).toBe('video')
    const result = recallByKeywordWithParsedClue([article, video], clue, {
      nowMs: NOW_MS,
      parsed
    })
    const ids = rankedIds(result)
    expect(ids).not.toContain(article.id)
    if (ids.length > 0) {
      expect(ids.every(id => id === video.id || memoryItemMatchesObjectType(video, 'video'))).toBe(
        true
      )
      expect(
        ids.every(id => {
          const item = id === video.id ? video : article
          return memoryItemMatchesObjectType(item, 'video')
        })
      ).toBe(true)
    }
  })
})

describe('纠错 · 核心词缺席 + 泛词 alone 不交付', () => {
  it('负例：区分性主题词缺席、仅短泛词正文命中 → 不佐证 / 不交付', () => {
    // 机制：相对长度切出「量子计算」为核心；条目仅撞「课程」→ 泛词 alone
    const noise = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0020',
      title: '逻辑思维入门笔记',
      // 正文故意只撞短泛词「课程」，不含主题核心「量子计算」
      text: '这门课程讲推理与论证，和物理前沿无关。重复课程字样便于词面命中。'
    })
    const contentTerms = ['量子计算', '课程']
    expect(selectDistinctiveContentTerms(contentTerms)).toContain('量子计算')
    expect(selectDistinctiveContentTerms(contentTerms)).not.toContain('课程')
    expect(itemCorroboratesContentTerms(noise, contentTerms)).toBe(false)
    const result = buildRecallResult(
      '量子计算课程',
      [
        {
          item: noise,
          score: RECALL_TOP_PICK_MIN_SCORE + 8,
          matchedFields: ['textExcerpt']
        }
      ],
      { contentTerms }
    )
    expect(result.outcome).toBe('no_match')
    expect(rankedIds(result)).toEqual([])
  })

  it('正例：核心词标题命中仍交付', () => {
    const hit = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0021',
      title: '量子计算导论课程大纲',
      url: 'https://example.com/quantum-course'
    })
    const contentTerms = ['量子计算', '课程']
    expect(itemCorroboratesContentTerms(hit, contentTerms)).toBe(true)
    const result = buildRecallResult(
      '量子计算课程',
      [
        {
          item: hit,
          score: RECALL_TOP_PICK_MIN_SCORE + 10,
          matchedFields: ['title']
        }
      ],
      { contentTerms }
    )
    expect(result.outcome).toBe('top_pick')
    expect(result.topPick?.item.id).toBe(hit.id)
  })

  it('负例纠错三：冰岛火山同形态——核心词缺席、仅弱标题泛词 → 零卡', () => {
    // 库外构造：标题只撞高频「模型/报道」，核心「冰岛/火山/喷发」缺席
    const weakTitle = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0030',
      title: '记忆模型文本报道摘要',
      text: '一篇关于通用记忆架构的笔记，与地质灾害无关。'
    })
    const contentTerms = ['冰岛', '火山', '喷发', '预测', '模型', '报道']
    const termDocumentFrequency = new Map([
      ['冰岛', 1],
      ['火山', 1],
      ['喷发', 1],
      ['预测', 12],
      ['模型', 40],
      ['报道', 35]
    ])
    const corpusDocumentCount = 50
    expect(
      selectDistinctiveContentTerms(contentTerms, { termDocumentFrequency, corpusDocumentCount })
    ).toEqual(expect.arrayContaining(['冰岛', '火山', '喷发']))
    const result = buildRecallResult(
      '讲冰岛火山喷发预测模型的那篇报道',
      [
        {
          item: weakTitle,
          score: RECALL_TOP_PICK_MIN_SCORE + 12,
          matchedFields: ['title']
        }
      ],
      { contentTerms, termDocumentFrequency, corpusDocumentCount }
    )
    expect(result.outcome).toBe('no_match')
    expect(rankedIds(result)).toEqual([])
  })

  it('负例纠错三：健身房同形态——核心词缺席、仅弱附注 → 零卡', () => {
    const wallSit = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0031',
      title: 'Wall sits',
      text: '靠墙静蹲动作说明。'
    })
    wallSit.clues = { ...wallSit.clues, note: '训练日打卡，计划里随便记一笔' }
    const contentTerms = ['健身房', '力量', '训练', '计划']
    const termDocumentFrequency = new Map([
      ['健身房', 1],
      ['力量', 2],
      ['训练', 30],
      ['计划', 28]
    ])
    const corpusDocumentCount = 40
    const result = buildRecallResult(
      '健身房力量训练计划',
      [
        {
          item: wallSit,
          score: RECALL_TOP_PICK_MIN_SCORE + 10,
          matchedFields: ['note']
        }
      ],
      { contentTerms, termDocumentFrequency, corpusDocumentCount }
    )
    expect(result.outcome).toBe('no_match')
    expect(rankedIds(result)).toEqual([])
  })

  it('负例纠错三：泛词单独撞中（高 df）→ 零卡', () => {
    const noise = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0032',
      title: '今日推荐与分析合集',
      url: 'https://example.com/recommend-analysis'
    })
    const contentTerms = ['推荐']
    const termDocumentFrequency = new Map([['推荐', 45]])
    const corpusDocumentCount = 50
    expect(
      selectDistinctiveContentTerms(contentTerms, { termDocumentFrequency, corpusDocumentCount })
    ).toEqual([])
    const result = buildRecallResult(
      '推荐',
      [
        {
          item: noise,
          score: RECALL_TOP_PICK_MIN_SCORE + 8,
          matchedFields: ['title']
        }
      ],
      { contentTerms, termDocumentFrequency, corpusDocumentCount }
    )
    expect(result.outcome).toBe('no_match')
    expect(rankedIds(result)).toEqual([])
  })

  it('库外构造：非当前库来源弱标题票仍零卡（换库成立）', () => {
    const alien = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0033',
      title: 'Research model overview report',
      text: 'Generic lab notes from another vault shape.'
    })
    const contentTerms = ['iceland', 'volcano', 'eruption', 'model', 'report']
    const termDocumentFrequency = new Map([
      ['iceland', 1],
      ['volcano', 1],
      ['eruption', 1],
      ['model', 80],
      ['report', 70]
    ])
    const corpusDocumentCount = 100
    const result = buildRecallResult(
      'iceland volcano eruption model report',
      [
        {
          item: alien,
          score: RECALL_TOP_PICK_MIN_SCORE + 9,
          matchedFields: ['title']
        }
      ],
      { contentTerms, termDocumentFrequency, corpusDocumentCount }
    )
    expect(result.outcome).toBe('no_match')
    expect(rankedIds(result)).toEqual([])
  })
})

describe('纠错三 · 纯类型+情绪代选占首', () => {
  it('纯类型+情绪：书签占首；用户摘录不得占首', () => {
    // 规则解析：悲伤的歌曲 → contentTerms=[]（情绪/状态剥离），走类型代选
    const songBm = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0040',
      title: '知足 - 五月天',
      url: 'https://music.example.org/song/zhizu',
      tags: ['song']
    })
    // 用户划词摘录（非 auto_extract）；有 song tag 可补位但不得占首
    const moodExcerpt = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0041',
      title: '一条关于悲伤的歌的讨论帖',
      text: '今晚好悲伤，转了一首旧歌的评论。',
      tags: ['song']
    })
    const matches: RecallMatch[] = [
      {
        item: moodExcerpt,
        score: RECALL_TOP_PICK_MIN_SCORE + 20,
        matchedFields: ['title', 'textExcerpt']
      },
      {
        item: songBm,
        score: RECALL_TOP_PICK_MIN_SCORE + 8,
        matchedFields: ['title']
      }
    ]
    const result = buildRecallResult('悲伤的歌曲', matches, {
      typeAnchor: 'song',
      objectTypes: ['song'],
      matchesObjectType: memoryItemMatchesObjectType,
      matchesObjectTypeForHardGate: memoryItemMatchesObjectType,
      typeHardGateApplied: true
    })
    expect(rankedIds(result)[0]).toBe(songBm.id)
    expect(rankedIds(result)).toContain(moodExcerpt.id)
  })

  it('纯类型+情绪：仅摘录无合格书签 → 诚实空（摘录不得冒充）', () => {
    const onlyExcerpt = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0042',
      title: '心情随笔',
      text: '很悲伤，想起一首歌，但本条不是曲目。'
    })
    const result = buildRecallResult(
      '悲伤的歌曲',
      [
        {
          item: onlyExcerpt,
          score: RECALL_TOP_PICK_MIN_SCORE + 10,
          matchedFields: ['textExcerpt']
        }
      ],
      {
        typeAnchor: 'song',
        objectTypes: ['song'],
        matchesObjectType: memoryItemMatchesObjectType,
        matchesObjectTypeForHardGate: memoryItemMatchesObjectType,
        typeHardGateApplied: true
      }
    )
    expect(result.outcome).toBe('no_match')
    expect(rankedIds(result)).toEqual([])
  })

  it('五月天形态回归：书签占首、无 tag 摘录不出卡', () => {
    const song = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0043',
      title: '温柔 - 五月天',
      url: 'https://music.example.org/song/wenrou',
      tags: ['song']
    })
    const noise = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0044',
      title: '演唱会见闻',
      text: '昨晚听了五月天的歌，写点观后感。'
    })
    const clue = '五月天的歌'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    const result = recallByKeywordWithParsedClue([noise, song], clue, {
      nowMs: NOW_MS,
      parsed
    })
    expect(rankedIds(result)[0]).toBe(song.id)
    expect(rankedIds(result)).not.toContain(noise.id)
  })

  it('库外构造：纯类型代选换库形态仍书签占首', () => {
    const indieSong = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0045',
      title: 'Indie ballad — rainy night',
      url: 'https://indie-label.example.org/tracks/rain',
      tags: ['song']
    })
    const tweetLike = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0046',
      title: 'sad songs thread',
      text: 'feeling melancholic tonight',
      tags: ['song']
    })
    // 无 contentTerms：纯类型代选形态（换库仍成立）
    const result = buildRecallResult(
      'sad songs',
      [
        {
          item: tweetLike,
          score: RECALL_TOP_PICK_MIN_SCORE + 15,
          matchedFields: ['title']
        },
        {
          item: indieSong,
          score: RECALL_TOP_PICK_MIN_SCORE + 6,
          matchedFields: ['title']
        }
      ],
      {
        typeAnchor: 'song',
        objectTypes: ['song'],
        matchesObjectType: memoryItemMatchesObjectType,
        matchesObjectTypeForHardGate: memoryItemMatchesObjectType,
        typeHardGateApplied: true
      }
    )
    expect(rankedIds(result)[0]).toBe(indieSong.id)
  })
})

describe('纠错 · 类型证据走内容理解（无 host 表）', () => {
  it('非名单来源：内容证据（tag/标题词面）仍归 song', () => {
    // 库外构造：自建站 URL 不在任何平台名单；靠 enrichment tag + 非 clueOnly 标题词面
    const indie = createTextExcerptMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      now: () => NOW,
      payload: {
        selectedText: '某一段温柔的旋律备注',
        sourceUrl: 'https://indie-label.example.org/releases/wenrou',
        pageTitle: '温柔 - 五月天（听歌曲目摘录）',
        domain: 'indie-label.example.org'
      },
      captureEntry: 'context_menu'
    })
    const withSongTag = {
      ...indie,
      clues: { ...indie.clues, tags: ['song'], title: indie.clues.title ?? indie.payload.pageTitle }
    }
    expect(memoryItemMatchesObjectType(withSongTag, 'song')).toBe(true)
  })

  it('名单内 host 但内容非歌曲 → 不得误归 song', () => {
    // 故意用旧「音乐站」host；标题无歌曲词面、无 song tag → 硬门不得认 song
    const essayOnMusicSite = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0022',
      title: '平台年度用户增长报告',
      url: 'https://music.163.com/news/industry-2026',
      tags: []
    })
    expect(memoryItemMatchesObjectType(essayOnMusicSite, 'song')).toBe(false)
  })

  it('歌曲 clue 类型代选：显式 song tag 摘录可补位；无 tag 不得出卡', () => {
    const withEvidence = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0023',
      title: '温柔 - 五月天',
      text: '某一段歌词摘录，来自非名单站。',
      tags: ['song']
    })
    const lyricNote = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0024',
      title: '心情随笔',
      text: '听着五月天想起往事，其实这篇只是心情摘录。'
    })
    const clue = '五月天的歌'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    const result = recallByKeywordWithParsedClue([withEvidence, lyricNote], clue, {
      nowMs: NOW_MS,
      parsed
    })
    const ids = rankedIds(result)
    expect(ids).toContain(withEvidence.id)
    expect(ids).not.toContain(lyricNote.id)
    for (const id of ids) {
      const item = id === withEvidence.id ? withEvidence : lyricNote
      expect(memoryItemMatchesObjectType(item, 'song')).toBe(true)
    }
  })
})

describe('交付门不变量③ · 交付总数硬上限', () => {
  it('强命中 + SANE 补位：展开 ≤ MAX_VISIBLE；首屏常量 = SANE topK', () => {
    expect(SANE_FUSION_TOP_K).toBe(RECALL_RESULT_PAGE_SIZE)
    const matches: RecallMatch[] = Array.from({ length: 24 }, (_, i) => {
      const item = bookmark({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa01${i.toString(16).padStart(2, '0')}`,
        title: `主题命中 ${i}`,
        url: `https://example.com/hit-${i}`
      })
      return {
        item,
        score: RECALL_TOP_PICK_MIN_SCORE + 20 - i,
        matchedFields: ['title'] as const
      }
    })
    const a0 = buildRecallResult('主题命中', matches, { contentTerms: ['主题', '命中'] })
    expect(rankedIds(a0).length).toBeLessThanOrEqual(RECALL_RESULT_MAX_VISIBLE_DOM)
    const a1Ids = matches.slice(0, 24).map(m => m.item.id)
    const fused = applySaneFusionToResult({
      a0Result: a0,
      a1SelectedIds: a1Ids,
      abstain: false,
      keywordLeaderProtected: true,
      candidatePool: matches,
      meta: { status: 'applied' }
    })
    const delivered = rankedIds(fused).length
    expect(delivered).toBeLessThanOrEqual(RECALL_RESULT_MAX_VISIBLE_DOM)
    expect(fused.totalRankedCount).toBeLessThanOrEqual(RECALL_RESULT_MAX_VISIBLE_DOM)
  })
})

describe('纠错四 · 真实 IDF + bridge df 强出口', () => {
  it('IDF：高 df 泛词硬置 0；稀缺词保留单调 log 分', () => {
    const nDoc = 40
    expect(nDoc).toBeGreaterThanOrEqual(CONTENT_TERM_HIGH_DF_MIN_CORPUS)
    const highDf = Math.ceil(nDoc * CONTENT_TERM_HIGH_DF_COVERAGE_MAX)
    expect(contentTermIdf(1, nDoc)).toBeGreaterThan(contentTermIdf(highDf - 1, nDoc))
    expect(
      selectDistinctiveContentTerms(['冰岛', '模型'], {
        termDocumentFrequency: new Map([
          ['冰岛', 1],
          ['模型', highDf]
        ]),
        corpusDocumentCount: nDoc
      })
    ).toEqual(['冰岛'])
  })

  it('IDF：半池均分不得再当区分性（同 df 同 idf）', () => {
    const nDoc = 20
    const a = contentTermIdf(5, nDoc)
    const b = contentTermIdf(5, nDoc)
    expect(a).toBe(b)
    expect(a).toBe(Math.log((nDoc + 1) / 6))
  })

  it('NEG-07（真机量级）：五核 content 仅中伴随词 → 覆盖率门零卡', () => {
    const weak = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0050',
      title: '记忆模型文本报道摘要',
      text: '通用架构笔记，与地质灾害无关。'
    })
    // 真机形态：核心词 df=0；伴随词模型/预测 df=1–2（禁造 25%+）
    const contentTerms = ['冰岛', '火山', '喷发', '预测', '模型']
    const nDoc = 100
    const termDocumentFrequency = new Map([
      ['冰岛', 0],
      ['火山', 0],
      ['喷发', 0],
      ['预测', 2],
      ['模型', 2]
    ])
    expect(
      itemHasStrongDeliveryCorroboration(weak, contentTerms, undefined, {
        termDocumentFrequency,
        corpusDocumentCount: nDoc
      })
    ).toBe(false)
    const result = buildRecallResult(
      '讲冰岛火山喷发预测模型的那篇报道',
      [
        {
          item: weak,
          score: RECALL_TOP_PICK_MIN_SCORE + 14,
          matchedFields: ['title']
        }
      ],
      {
        contentTerms,
        termDocumentFrequency,
        corpusDocumentCount: nDoc
      }
    )
    expect(result.outcome).toBe('no_match')
    expect(rankedIds(result)).toEqual([])
  })

  it('XN-27 content 路径：健身房/力量训练缺席 + 仅中计划 → 零卡', () => {
    const noise = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0051',
      title: '周末随笔',
      text: '无关正文。',
      tags: []
    })
    const withNote = {
      ...noise,
      clues: { ...noise.clues, note: '下周训练计划草稿' }
    }
    const contentTerms = ['健身房', '力量训练', '计划']
    const nDoc = 100
    const termDocumentFrequency = new Map([
      ['健身房', 0],
      ['力量训练', 0],
      ['计划', 2]
    ])
    expect(
      itemHasStrongDeliveryCorroboration(withNote, contentTerms, undefined, {
        termDocumentFrequency,
        corpusDocumentCount: nDoc
      })
    ).toBe(false)
  })

  it('XN-27 bridge 侧门：content 双缺席 + 单 bridge plan + strongSemantic → 零卡', () => {
    const noise = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0054',
      title: 'Weekend notes',
      text: 'Unrelated body.'
    })
    const withNote = {
      ...noise,
      clues: { ...noise.clues, note: 'draft training plan for next week' }
    }
    const contentTerms = ['健身房', '力量训练', '计划']
    const bridgeTerms = ['gym', 'strength', 'plan']
    const nDoc = 100
    const termDocumentFrequency = new Map([
      ['健身房', 0],
      ['力量训练', 0],
      ['计划', 2],
      ['gym', 0],
      ['strength', 0],
      ['plan', 2]
    ])
    expect(
      itemHasStrongDeliveryCorroboration(withNote, contentTerms, undefined, {
        bridgeTerms,
        termDocumentFrequency,
        corpusDocumentCount: nDoc,
        strongSemanticItemIds: new Set([withNote.id])
      })
    ).toBe(false)
  })

  it('正例：区分性 bridge 紧凑 ≥2 → 强出口', () => {
    const hit = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0052',
      title: 'Iceland volcano eruption timeline',
      text: 'Field notes on the Reykjavik plume.'
    })
    const contentTerms = ['冰岛', '火山', '喷发']
    const bridgeTerms = ['iceland', 'volcano', 'eruption', 'model']
    const termDocumentFrequency = new Map([
      ['冰岛', 0],
      ['火山', 0],
      ['喷发', 0],
      ['iceland', 2],
      ['volcano', 2],
      ['eruption', 1],
      ['model', 30]
    ])
    const corpusDocumentCount = 60
    expect(
      itemHasStrongDeliveryCorroboration(hit, contentTerms, undefined, {
        bridgeTerms,
        termDocumentFrequency,
        corpusDocumentCount
      })
    ).toBe(true)
    const result = buildRecallResult(
      '冰岛火山喷发那篇',
      [
        {
          item: hit,
          score: RECALL_TOP_PICK_MIN_SCORE + 11,
          matchedFields: ['title']
        }
      ],
      {
        contentTerms,
        bridgeTerms,
        termDocumentFrequency,
        corpusDocumentCount
      }
    )
    expect(result.outcome).toBe('top_pick')
    expect(result.topPick?.item.id).toBe(hit.id)
  })

  it('正例：区分性 bridge 紧凑 ≥1 + 强语义 → 强出口', () => {
    const hit = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0053',
      title: 'Iceland field diary',
      text: 'Notes from the ridge.'
    })
    // 单核缺席（absent=1）才开 ≥1+强语义侧门；双核全缺席走 XN-27 多核门
    const contentTerms = ['火山']
    const bridgeTerms = ['iceland', 'model', 'report']
    const termDocumentFrequency = new Map([
      ['火山', 0],
      ['iceland', 1],
      ['model', 28],
      ['report', 24]
    ])
    const corpusDocumentCount = 55
    expect(
      itemHasStrongDeliveryCorroboration(hit, contentTerms, undefined, {
        bridgeTerms,
        termDocumentFrequency,
        corpusDocumentCount,
        strongSemanticItemIds: new Set([hit.id])
      })
    ).toBe(true)
  })

  it('buildContentTermDocumentFrequency：bridge 进表；全缺席 content 不得抬核', () => {
    const fillers = Array.from({ length: 12 }, (_, i) =>
      bookmark({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa06${i.toString(16).padStart(2, '0')}`,
        title: i < 4 ? `model digest ${i}` : `unrelated vault note ${i}`,
        url: `https://example.com/f-${i}`
      })
    )
    const { termDocumentFrequency, corpusDocumentCount } = buildContentTermDocumentFrequency(
      fillers,
      ['冰岛', '火山'],
      ['model', 'iceland']
    )
    expect(corpusDocumentCount).toBe(12)
    expect(termDocumentFrequency.get('model')).toBe(4)
    expect(termDocumentFrequency.get('冰岛')).toBe(0)
    expect(termDocumentFrequency.get('iceland')).toBe(0)
    expect(
      selectDistinctiveContentTerms(['冰岛', '火山'], {
        termDocumentFrequency,
        corpusDocumentCount
      })
    ).toEqual([])
  })
})

describe('纠错四 · 情歌隐式 song 锚', () => {
  it('clueImplies / reinforce：情歌、找首…歌补 song；诗歌/歌手不补', () => {
    expect(clueImpliesSongObjectType('找首失恋的情歌')).toBe(true)
    expect(reinforceSongObjectType('找首失恋的情歌', [])).toEqual(['song'])
    expect(clueImpliesSongObjectType('读一首诗歌')).toBe(false)
    expect(reinforceSongObjectType('读一首诗歌', [])).toEqual([])
    expect(clueImpliesSongObjectType('那个歌手的访谈')).toBe(false)
  })

  it('groundObjectTypes：隐式情歌表面保留/补全 song', () => {
    expect(groundObjectTypes('找首失恋的情歌', ['song'])).toEqual(expect.arrayContaining(['song']))
    expect(groundObjectTypes('找首失恋的情歌', undefined)).toEqual(expect.arrayContaining(['song']))
  })

  it('X-04：map 全链「找首失恋的情歌」→ typeAnchor=song 且 content/bridge 空', () => {
    const parsed = mapLlmProposalToParsedClue(
      '找首失恋的情歌',
      {
        intent: 'recall',
        objectTypes: ['song'],
        contentTerms: ['失恋', '情歌'],
        bridgeTerms: ['heartbreak', 'love song']
      },
      NOW_MS
    )
    expect(parsed.objectTypes).toContain('song')
    expect(parsed.typeAnchor).toBe('song')
    expect(parsed.contentTerms).toEqual([])
    expect(parsed.bridgeTerms ?? []).toEqual([])
    expect(parsed.fitContext?.some(p => p.includes('失恋'))).toBe(true)
  })
})

describe('纠错五 · 覆盖率门 / 媒体锚 / 动词归一', () => {
  it('对偶正例：量子缺席 + 矩阵命中 → top_pick（|D|≤2 保 ≥1）', () => {
    const hit = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0070',
      title: '线性代数矩阵笔记',
      text: '课堂摘录。'
    })
    const contentTerms = ['量子', '矩阵']
    const nDoc = 100
    const termDocumentFrequency = new Map([
      ['量子', 0],
      ['矩阵', 2]
    ])
    const result = buildRecallResult(
      '量子矩阵那篇',
      [{ item: hit, score: RECALL_TOP_PICK_MIN_SCORE + 10, matchedFields: ['title'] }],
      { contentTerms, termDocumentFrequency, corpusDocumentCount: nDoc }
    )
    expect(result.outcome).toBe('top_pick')
    expect(result.topPick?.item.id).toBe(hit.id)
  })

  it('对偶正例：量子/矩阵/分解 覆盖率够 → top_pick', () => {
    const hit = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0071',
      title: '矩阵分解导读',
      text: '课堂摘录。'
    })
    const contentTerms = ['量子', '矩阵', '分解']
    const nDoc = 100
    const termDocumentFrequency = new Map([
      ['量子', 0],
      ['矩阵', 2],
      ['分解', 3]
    ])
    const result = buildRecallResult(
      '量子矩阵分解',
      [{ item: hit, score: RECALL_TOP_PICK_MIN_SCORE + 10, matchedFields: ['title'] }],
      { contentTerms, termDocumentFrequency, corpusDocumentCount: nDoc }
    )
    expect(result.outcome).toBe('top_pick')
    expect(result.topPick?.item.id).toBe(hit.id)
  })

  it('X-07：单主题超级英雄缺席 + bridge 复仇者 + strongSemantic → top_pick', () => {
    const hit = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0072',
      title: '复仇者联盟4',
      url: 'https://example.com/avengers-4',
      tags: ['video']
    })
    const contentTerms = ['超级英雄']
    const bridgeTerms = ['复仇者']
    const nDoc = 100
    const termDocumentFrequency = new Map([
      ['超级英雄', 0],
      ['复仇者', 1]
    ])
    expect(
      itemHasStrongDeliveryCorroboration(hit, contentTerms, undefined, {
        bridgeTerms,
        termDocumentFrequency,
        corpusDocumentCount: nDoc,
        strongSemanticItemIds: new Set([hit.id])
      })
    ).toBe(true)
    const result = buildRecallResult(
      '超级英雄那部电影',
      [{ item: hit, score: RECALL_TOP_PICK_MIN_SCORE + 12, matchedFields: ['title'] }],
      {
        contentTerms,
        bridgeTerms,
        termDocumentFrequency,
        corpusDocumentCount: nDoc,
        strongSemanticItemIds: new Set([hit.id])
      }
    )
    expect(result.outcome).toBe('top_pick')
    expect(result.topPick?.item.id).toBe(hit.id)
  })

  it('X-10：video 锚零 content + 仅 bridge 抬异主题摘录 → 不占首诚实空', () => {
    const offTopic = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0073',
      // 标题撞 bridge「记忆」；正文故意不含 content 核心词「学习方法」
      title: '记忆宫殿入门笔记',
      text: '一段异主题随记，与目标线索核心词无关。',
      tags: ['video']
    })
    const contentTerms = ['学习方法']
    const bridgeTerms = ['记忆', '笔记']
    const nDoc = 100
    const termDocumentFrequency = new Map([
      ['学习方法', 0],
      ['记忆', 2],
      ['笔记', 2]
    ])
    const result = buildRecallResult(
      '学习方法那个视频',
      [
        {
          item: offTopic,
          score: RECALL_TOP_PICK_MIN_SCORE + 16,
          matchedFields: ['title']
        }
      ],
      {
        contentTerms,
        bridgeTerms,
        termDocumentFrequency,
        corpusDocumentCount: nDoc,
        strongSemanticItemIds: new Set([offTopic.id]),
        typeAnchor: 'video',
        objectTypes: ['video'],
        matchesObjectType: memoryItemMatchesObjectType,
        matchesObjectTypeForHardGate: memoryItemMatchesObjectType,
        typeHardGateApplied: true
      }
    )
    expect(result.outcome).toBe('no_match')
    expect(result.topPick).toBeNull()
    expect(rankedIds(result)).toEqual([])
  })

  it('X-04 端到端：情歌约束邻域 song 书签占首；无 tag 失恋摘录不出卡', () => {
    const songBm = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0074',
      title: '晴天 - 周杰伦',
      url: 'https://music.example.com/qingtian',
      tags: ['song']
    })
    const heartbreakExcerpt = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0075',
      title: '失恋日记',
      text: '一段关于分手的心情摘录，不是歌。'
    })
    const parsed = mapLlmProposalToParsedClue(
      '找首失恋的情歌',
      {
        intent: 'recall',
        objectTypes: ['song'],
        contentTerms: ['失恋', '情歌'],
        bridgeTerms: ['heartbreak', 'love song']
      },
      NOW_MS
    )
    expect(parsed.typeAnchor).toBe('song')
    expect(parsed.contentTerms).toEqual([])
    expect(parsed.bridgeTerms ?? []).toEqual([])
    const result = recallByKeywordWithParsedClue([songBm, heartbreakExcerpt], '找首失恋的情歌', {
      nowMs: NOW_MS,
      parsed
    })
    expect(result.outcome).toBe('top_pick')
    expect(result.topPick?.item.id).toBe(songBm.id)
    expect(rankedIds(result)).not.toContain(heartbreakExcerpt.id)
  })

  it('动词归一：前几天看过的电影 ≈ 收藏过的电影（同库同交付集合）', () => {
    const movies = [
      bookmark({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0080',
        title: '星际穿越 电影',
        url: 'https://example.com/interstellar',
        tags: ['video']
      }),
      bookmark({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0081',
        title: '盗梦空间 电影',
        url: 'https://example.com/inception',
        tags: ['video']
      }),
      bookmark({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0082',
        title: '无关食谱',
        url: 'https://example.com/recipe',
        tags: []
      })
    ]
    const watched = mapLlmProposalToParsedClue(
      '前几天看过的电影',
      {
        intent: 'recall',
        objectTypes: ['video'],
        timeLabel: 'recent',
        contentTerms: ['看过', '电影'],
        bridgeTerms: ['watched', 'movie']
      },
      NOW_MS
    )
    const collected = mapLlmProposalToParsedClue(
      '收藏过的电影',
      {
        intent: 'recall',
        objectTypes: ['video'],
        contentTerms: ['收藏', '电影'],
        bridgeTerms: ['collected', 'movie']
      },
      NOW_MS
    )
    // 动词不进硬 content；子体裁「电影」保留；跨语 movie 可留 bridge
    expect(watched.contentTerms).toEqual(['电影'])
    expect(collected.contentTerms).toEqual(['电影'])
    expect(watched.bridgeTerms ?? []).not.toContain('watched')
    expect(collected.bridgeTerms ?? []).not.toContain('collected')
    const a = recallByKeywordWithParsedClue(movies, '前几天看过的电影', {
      nowMs: NOW_MS,
      parsed: watched
    })
    const b = recallByKeywordWithParsedClue(movies, '收藏过的电影', {
      nowMs: NOW_MS,
      parsed: collected
    })
    expect(new Set(rankedIds(a))).toEqual(new Set(rankedIds(b)))
    expect(rankedIds(a).length).toBeGreaterThan(0)
    expect(rankedIds(a)).not.toContain(movies[2]!.id)
  })
})

describe('纠错六 · XN-27 / X-10 / A-01 / 动词对偶 / SANE', () => {
  it('A-01：detectObjectTypesFromText 不因 tracking/track 误钉 song', () => {
    expect(detectObjectTypesFromText('Order tracking email')).not.toContain('song')
    // track / music / 音乐均 clueOnly；条目侧与词典解耦（纠错十九 · S3）
    expect(detectObjectTypesFromText('shipping track status update')).not.toContain('song')
    expect(detectObjectTypesFromText('NetEase Cloud Music')).not.toContain('song')
    expect(detectObjectTypesFromText('QQ音乐 - 温柔')).not.toContain('song')
    expect(detectObjectTypesFromText('听歌笔记：温柔')).toContain('song')
  })

  it('A-01/X-04 端到端：五月天占首；Lyria/Gmail 无 song tag 不出卡', () => {
    const mayday = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0090',
      title: '五月天 - 温柔',
      url: 'https://music.example.com/mayday-wenrou',
      tags: ['song']
    })
    // 无 music/song 词面：避免硬门表面误放行；真机 Lyria 靠 enrichment 不钉 song
    const lyria = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0091',
      title: 'Lyria generative audio studio',
      url: 'https://lyria.example.com/generator',
      tags: []
    })
    const gmail = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0092',
      title: 'Order tracking email',
      text: 'Your package tracking number is 1Z999.',
      tags: []
    })
    expect(detectObjectTypesFromText(gmail.clues.title ?? '')).not.toContain('song')

    for (const clue of ['悲伤的歌曲', '找首失恋的情歌'] as const) {
      const parsed = mapLlmProposalToParsedClue(
        clue,
        {
          intent: 'recall',
          objectTypes: ['song'],
          contentTerms: clue === '找首失恋的情歌' ? ['失恋', '情歌'] : ['悲伤', '歌曲'],
          bridgeTerms: ['sad', 'song']
        },
        NOW_MS
      )
      expect(parsed.typeAnchor).toBe('song')
      const result = recallByKeywordWithParsedClue([mayday, lyria, gmail], clue, {
        nowMs: NOW_MS,
        parsed
      })
      expect(result.outcome).toBe('top_pick')
      expect(result.topPick?.item.id).toBe(mayday.id)
      expect(rankedIds(result)).not.toContain(lyria.id)
      expect(rankedIds(result)).not.toContain(gmail.id)
    }
  })

  it('XN-27：content 全员 df=0 → absent=3；Wall sits 单/双伴随 bridge 零卡', () => {
    const wall = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0093',
      title: 'Wall sits',
      text: 'Unrelated body text about office chairs.'
    })
    const withStrength = {
      ...wall,
      clues: { ...wall.clues, note: 'practice strength tomorrow' }
    }
    const withStrengthPlan = {
      ...wall,
      clues: { ...wall.clues, note: 'strength and plan for next week' }
    }
    const contentTerms = ['健身房', '力量训练', '计划']
    const bridgeTerms = ['gym', 'strength', 'training', 'plan']
    const nDoc = 100
    const termDocumentFrequency = new Map([
      ['健身房', 0],
      ['力量训练', 0],
      ['计划', 0],
      ['gym', 0],
      ['strength', 0],
      ['training', 0],
      ['plan', 2]
    ])
    const meta = computeDistinctiveContentMeta(contentTerms, {
      termDocumentFrequency,
      corpusDocumentCount: nDoc
    })
    expect(meta.distinctive).toEqual([])
    expect(meta.absentDistinctiveCount).toBe(3)

    expect(
      itemHasStrongDeliveryCorroboration(withStrength, contentTerms, undefined, {
        bridgeTerms,
        termDocumentFrequency,
        corpusDocumentCount: nDoc,
        strongSemanticItemIds: new Set([withStrength.id])
      })
    ).toBe(false)
    expect(
      itemHasStrongDeliveryCorroboration(withStrengthPlan, contentTerms, undefined, {
        bridgeTerms,
        termDocumentFrequency,
        corpusDocumentCount: nDoc
      })
    ).toBe(false)
  })

  it('XN-27 对偶正例：冰岛/火山/喷发全 df=0 + 英文三核高覆盖 → top_pick', () => {
    const hit = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0094',
      title: 'Iceland volcano eruption field notes',
      text: 'Ridge diary.'
    })
    const contentTerms = ['冰岛', '火山', '喷发']
    const bridgeTerms = ['iceland', 'volcano', 'eruption']
    const nDoc = 100
    const termDocumentFrequency = new Map([
      ['冰岛', 0],
      ['火山', 0],
      ['喷发', 0],
      ['iceland', 2],
      ['volcano', 2],
      ['eruption', 1]
    ])
    expect(
      itemHasStrongDeliveryCorroboration(hit, contentTerms, undefined, {
        bridgeTerms,
        termDocumentFrequency,
        corpusDocumentCount: nDoc
      })
    ).toBe(true)
    const result = buildRecallResult(
      '冰岛火山喷发那篇',
      [{ item: hit, score: RECALL_TOP_PICK_MIN_SCORE + 12, matchedFields: ['title'] }],
      { contentTerms, bridgeTerms, termDocumentFrequency, corpusDocumentCount: nDoc }
    )
    expect(result.outcome).toBe('top_pick')
    expect(result.topPick?.item.id).toBe(hit.id)
  })

  it('XN-27 noteMatches：不因入池短路抬强出口（未来开启前门锁）', () => {
    const hit = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0095',
      title: 'Weekend notes',
      text: 'No topical anchors here.'
    })
    const contentTerms = ['健身房', '力量训练', '计划']
    const nDoc = 100
    const termDocumentFrequency = new Map([
      ['健身房', 0],
      ['力量训练', 0],
      ['计划', 0]
    ])
    const noteMatches = new Map([
      [
        hit.id,
        {
          noteId: 'note-xn27-lock',
          sourceMemoryItemId: hit.id,
          matchedTerms: [],
          soleCorroboration: true,
          propositionText: 'gym strength plan paraphrase',
          topicAnchor: ['fitness'],
          propositionIndex: 0,
          matchKind: 'semantic' as const,
          semanticScore: 0.7
        }
      ]
    ])
    expect(itemCorroboratesContentTerms(hit, contentTerms, noteMatches)).toBe(true)
    expect(
      itemHasStrongDeliveryCorroboration(hit, contentTerms, noteMatches, {
        termDocumentFrequency,
        corpusDocumentCount: nDoc
      })
    ).toBe(false)
  })

  it('X-10：长正文偶含学习使 contentHit=1 但区分性紧凑=0 → no_match；纯语义不复活摘录', () => {
    const offTopic = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0096',
      title: '记忆宫殿随记',
      text: '很长的正文里偶然写到学习两个字，其余与方法无关。'.repeat(3),
      tags: ['video']
    })
    const contentTerms = ['学习', '方法']
    const bridgeTerms = ['记忆']
    const nDoc = 100
    const termDocumentFrequency = new Map([
      ['学习', 0],
      ['方法', 0],
      ['记忆', 2]
    ])
    const result = buildRecallResult(
      '学习方法那个视频',
      [
        {
          item: offTopic,
          score: RECALL_TOP_PICK_MIN_SCORE + 16,
          matchedFields: ['title']
        }
      ],
      {
        contentTerms,
        bridgeTerms,
        termDocumentFrequency,
        corpusDocumentCount: nDoc,
        strongSemanticItemIds: new Set([offTopic.id]),
        typeAnchor: 'video',
        objectTypes: ['video'],
        matchesObjectType: memoryItemMatchesObjectType,
        matchesObjectTypeForHardGate: memoryItemMatchesObjectType,
        typeHardGateApplied: true,
        allowPureSemanticDelivery: true,
        semanticSimilarityById: new Map([
          [offTopic.id, Math.max(0.65, HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE)]
        ]),
        pureSemanticMinCosine: HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE
      }
    )
    expect(result.outcome).toBe('no_match')
    expect(result.topPick).toBeNull()
    expect(rankedIds(result)).toEqual([])
  })

  it('动词对偶：VERB-01 脏提案与 VERB-02 偷渡提案 contentTerms 一致且同库交付', () => {
    const movies = [
      bookmark({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0097',
        title: '星际穿越 电影',
        url: 'https://example.com/interstellar',
        tags: ['video']
      }),
      bookmark({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0098',
        title: '盗梦空间 电影',
        url: 'https://example.com/inception',
        tags: ['video']
      }),
      bookmark({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0099',
        title: 'Netflix help center',
        url: 'https://help.netflix.com/',
        tags: []
      }),
      excerpt({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa009a',
        title: '观影随记',
        text: '昨晚随便写的，不是片库条目。',
        tags: []
      })
    ]
    // VERB-01 脏：动词+体裁挤在 content
    const verb01 = mapLlmProposalToParsedClue(
      '前几天看过的电影',
      {
        intent: 'recall',
        objectTypes: ['video'],
        timeLabel: 'recent',
        contentTerms: ['看过', '电影'],
        bridgeTerms: ['watched', 'movie']
      },
      NOW_MS
    )
    // VERB-02 偷渡：objectTypeOther / bridge 试图升回
    const verb02 = mapLlmProposalToParsedClue(
      '收藏过的电影',
      {
        intent: 'recall',
        objectTypes: ['video'],
        objectTypeOther: '电影',
        contentTerms: ['收藏'],
        bridgeTerms: ['collected', 'movie', 'video']
      },
      NOW_MS
    )
    expect(verb01.contentTerms).toEqual(['电影'])
    expect(verb02.contentTerms).toEqual(['电影'])
    expect(verb01.bridgeTerms ?? []).not.toEqual(expect.arrayContaining(['watched', 'video']))
    expect(verb02.bridgeTerms ?? []).not.toEqual(expect.arrayContaining(['collected', 'video']))

    const a = recallByKeywordWithParsedClue(movies, '前几天看过的电影', {
      nowMs: NOW_MS,
      parsed: verb01
    })
    const b = recallByKeywordWithParsedClue(movies, '收藏过的电影', {
      nowMs: NOW_MS,
      parsed: verb02
    })
    expect(new Set(rankedIds(a))).toEqual(new Set(rankedIds(b)))
    expect(rankedIds(a).length).toBeGreaterThan(0)
    expect(rankedIds(a)).not.toContain(movies[2]!.id)
    expect(rankedIds(a)).not.toContain(movies[3]!.id)
  })

  it('SANE：约束邻域且 fitContext 空 → skip（与 adjudicate 对齐）', () => {
    const decision = shouldTriggerSane({
      result: {
        outcome: 'top_pick',
        topPick: null,
        alsoPossible: [],
        totalRankedCount: 0,
        clue: '刚存的书签'
      },
      online: true,
      skip: true,
      hasCompleter: true,
      keywordLeaderProtected: false
    })
    expect(decision.trigger).toBe(false)
    expect(decision.reason).toBe('caller_skip')
  })
})

describe('纠错七 · bridge 出口 / 子体裁空保留 / Lyria / fit / 覆盖率 30', () => {
  /** nDoc=100 噪声书签（标题不含本批主题词）；与目标条目一并现算 df。 */
  function noiseCorpus(count: number, idBase: number): MemoryItem[] {
    return Array.from({ length: count }, (_, i) =>
      bookmark({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${(0xbbbb0000 + idBase + i).toString(16).padStart(12, '0')}`,
        title: `noise vault filler digest ${idBase}-${i}`,
        url: `https://example.com/noise-${idBase}-${i}`
      })
    )
  }

  it('X-07：复仇者联盟4 无电影字样；contentTerms 只剩超级英雄；top_pick', () => {
    const hit = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00a1',
      title: '复仇者联盟4',
      url: 'https://example.com/avengers-4',
      tags: ['video']
    })
    const items = [...noiseCorpus(99, 0xa100), hit]
    const parsed = mapLlmProposalToParsedClue(
      '超级英雄那部电影',
      {
        intent: 'recall',
        objectTypes: ['video'],
        contentTerms: ['超级英雄', '电影'],
        bridgeTerms: ['复仇者', 'avengers', 'marvel']
      },
      NOW_MS
    )
    expect(parsed.contentTerms).toEqual(['超级英雄'])
    expect(parsed.contentTerms).not.toContain('电影')
    const bridgeTerms = parsed.bridgeTerms ?? []
    const { termDocumentFrequency, corpusDocumentCount } = buildContentTermDocumentFrequency(
      items,
      parsed.contentTerms,
      bridgeTerms
    )
    expect(corpusDocumentCount).toBe(100)
    expect(termDocumentFrequency.get('超级英雄') ?? 0).toBe(0)
    expect(termDocumentFrequency.get('电影') ?? 0).toBe(0)
    expect(
      itemHasStrongDeliveryCorroboration(hit, parsed.contentTerms, undefined, {
        bridgeTerms,
        termDocumentFrequency,
        corpusDocumentCount,
        strongSemanticItemIds: new Set([hit.id])
      })
    ).toBe(true)
    const result = buildRecallResult(
      '超级英雄那部电影',
      [{ item: hit, score: RECALL_TOP_PICK_MIN_SCORE + 12, matchedFields: ['title'] }],
      {
        contentTerms: parsed.contentTerms,
        bridgeTerms,
        termDocumentFrequency,
        corpusDocumentCount,
        strongSemanticItemIds: new Set([hit.id])
      }
    )
    expect(result.outcome).toBe('top_pick')
    expect(result.topPick?.item.id).toBe(hit.id)
  })

  it('FZ-04：英文黎曼书签；发散 bridge 含 ≥2 个 df=0 词；纯跨语言双桥仍过', () => {
    // 纠错十八：全员缺席不因 absent_b≥2 抬 minBridgeHits；双撞即可
    const hit = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00a2',
      title: 'Riemann hypothesis primer number theory',
      url: 'https://example.com/riemann-hypothesis'
    })
    const items = [...noiseCorpus(99, 0xa200), hit]
    const contentTerms = ['黎曼', '猜想', '数论']
    const bridgeTerms = ['riemann', 'hypothesis', 'primer', 'manifold', 'topology']
    const { termDocumentFrequency, corpusDocumentCount } = buildContentTermDocumentFrequency(
      items,
      contentTerms,
      bridgeTerms
    )
    expect(corpusDocumentCount).toBe(100)
    expect(termDocumentFrequency.get('黎曼') ?? 0).toBe(0)
    expect(termDocumentFrequency.get('manifold') ?? 0).toBe(0)
    expect(termDocumentFrequency.get('topology') ?? 0).toBe(0)
    expect(termDocumentFrequency.get('riemann') ?? 0).toBeGreaterThan(0)
    expect(termDocumentFrequency.get('hypothesis') ?? 0).toBeGreaterThan(0)
    expect(
      allDistinctiveContentTermsAbsentInCorpus(contentTerms, {
        termDocumentFrequency,
        corpusDocumentCount
      })
    ).toBe(true)
    expect(
      minDistinctiveBridgeCompactHitsForStrongDelivery(bridgeTerms, {
        termDocumentFrequency,
        corpusDocumentCount,
        contentAbsentDistinctiveCount: 3,
        allContentDistinctiveAbsent: true
      })
    ).toBe(2)
    expect(
      itemHasStrongDeliveryCorroboration(hit, contentTerms, undefined, {
        bridgeTerms,
        termDocumentFrequency,
        corpusDocumentCount
      })
    ).toBe(true)
    const result = buildRecallResult(
      '黎曼猜想那篇',
      [{ item: hit, score: RECALL_TOP_PICK_MIN_SCORE + 12, matchedFields: ['title'] }],
      { contentTerms, bridgeTerms, termDocumentFrequency, corpusDocumentCount }
    )
    expect(result.outcome).toBe('top_pick')
    expect(result.topPick?.item.id).toBe(hit.id)
  })

  it('XN-27：Wall sits note training+plan；两种 absent 形态均 no_match；冰岛对偶 top_pick', () => {
    const wall = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00a3',
      title: 'Wall sits',
      text: 'Unrelated body text about office chairs.'
    })
    const withNote = {
      ...wall,
      clues: { ...wall.clues, note: 'draft training plan for next week' }
    }
    const iceland = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00a4',
      title: 'Iceland volcano eruption field notes',
      text: 'Ridge diary.'
    })
    const contentTerms = ['健身房', '力量训练', '计划']
    const bridgeTerms = ['gym', 'strength', 'training', 'plan']
    const itemsA = [...noiseCorpus(98, 0xa300), withNote, iceland]
    const dfA = buildContentTermDocumentFrequency(itemsA, contentTerms, bridgeTerms)
    expect(dfA.termDocumentFrequency.get('健身房') ?? 0).toBe(0)
    expect(dfA.termDocumentFrequency.get('力量训练') ?? 0).toBe(0)
    expect(
      itemHasStrongDeliveryCorroboration(withNote, contentTerms, undefined, {
        bridgeTerms,
        termDocumentFrequency: dfA.termDocumentFrequency,
        corpusDocumentCount: dfA.corpusDocumentCount,
        strongSemanticItemIds: new Set([withNote.id])
      })
    ).toBe(false)

    const planNoise = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00a5',
      title: 'Weekly plan template',
      url: 'https://example.com/weekly-plan'
    })
    const itemsB = [...noiseCorpus(97, 0xa400), withNote, iceland, planNoise]
    const dfB = buildContentTermDocumentFrequency(itemsB, contentTerms, bridgeTerms)
    expect(dfB.termDocumentFrequency.get('plan') ?? 0).toBeGreaterThan(0)
    expect(
      itemHasStrongDeliveryCorroboration(withNote, contentTerms, undefined, {
        bridgeTerms,
        termDocumentFrequency: dfB.termDocumentFrequency,
        corpusDocumentCount: dfB.corpusDocumentCount
      })
    ).toBe(false)

    const iceContent = ['冰岛', '火山', '喷发']
    const iceBridge = ['iceland', 'volcano', 'eruption']
    const iceItems = [...noiseCorpus(99, 0xa500), iceland]
    const dfIce = buildContentTermDocumentFrequency(iceItems, iceContent, iceBridge)
    expect(
      itemHasStrongDeliveryCorroboration(iceland, iceContent, undefined, {
        bridgeTerms: iceBridge,
        termDocumentFrequency: dfIce.termDocumentFrequency,
        corpusDocumentCount: dfIce.corpusDocumentCount
      })
    ).toBe(true)
    const iceResult = buildRecallResult(
      '冰岛火山喷发那篇',
      [{ item: iceland, score: RECALL_TOP_PICK_MIN_SCORE + 12, matchedFields: ['title'] }],
      {
        contentTerms: iceContent,
        bridgeTerms: iceBridge,
        termDocumentFrequency: dfIce.termDocumentFrequency,
        corpusDocumentCount: dfIce.corpusDocumentCount
      }
    )
    expect(iceResult.outcome).toBe('top_pick')
    expect(iceResult.topPick?.item.id).toBe(iceland.id)
  })

  it('Lyria：标题含 music + LLM page/summary 无 song；QQ音乐 / Apple Music 保留 song；fit 含 summary', () => {
    const ruleSong = enrichMemoryClues({
      title: 'Lyria generative music studio',
      url: 'https://lyria.example.com/generator'
    })
    expect(ruleSong.tags).not.toContain('song')

    const lyriaMerged = mergeMemoryClueEnrichment({
      existing: { tags: ['song', 'bookmark'] },
      rule: { tags: ['song'], keywords: ['song'], entities: [] },
      proposal: {
        objectType: 'page',
        summary: 'Generative audio tool discussion, not a track page'
      }
    })
    expect(lyriaMerged.tags).toContain('page')
    expect(lyriaMerged.tags).not.toContain('song')

    const lyriaBase = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00a6',
      title: 'Lyria generative music studio',
      url: 'https://lyria.example.com/generator',
      tags: lyriaMerged.tags
    })
    const lyria = {
      ...lyriaBase,
      clues: {
        ...lyriaBase.clues,
        summary: 'Generative audio tool discussion, not a track page',
        tags: lyriaMerged.tags
      }
    }
    expect(memoryItemMatchesObjectType(lyria, 'song')).toBe(false)
    expect(detectObjectTypesFromText(lyria.clues.title ?? '')).not.toContain('song')

    // R1b+：pathname song/songs token = 媒体实证（与 summary 词面并集）；无 tag 亦认实证
    const qqBare = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00a7',
      title: 'QQ音乐 - 温柔',
      url: 'https://y.qq.com/n/ryqq/songDetail/001',
      tags: []
    })
    expect(memoryItemMatchesObjectType(qqBare, 'song')).toBe(true)
    const qqTaggedOnly = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00a71',
      title: 'QQ音乐 - 温柔',
      url: 'https://y.qq.com/n/ryqq/songDetail/001',
      tags: ['song'],
      dirtySongTag: true
    })
    expect(memoryItemMatchesObjectType(qqTaggedOnly, 'song')).toBe(true)
    const qqTaggedWithEvidence = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00a72',
      title: 'QQ音乐 - 温柔',
      url: 'https://y.qq.com/n/ryqq/songDetail/002',
      tags: ['song'],
      summary: '听歌曲目：温柔'
    })
    expect(memoryItemMatchesObjectType(qqTaggedWithEvidence, 'song')).toBe(true)

    const appleBase = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00a8',
      title: 'Apple Music - 晴天',
      url: 'https://music.apple.com/song/qingtian',
      tags: ['song', 'bookmark']
    })
    const apple = {
      ...appleBase,
      clues: {
        ...appleBase.clues,
        summary: '听歌同步：晴天，周杰伦曲目',
        tags: ['song', 'bookmark']
      }
    }
    const scrubbed = mergeEnrichmentIntoMemoryItem(apple)
    expect(scrubbed.item.clues.tags).toContain('song')
    expect(memoryItemMatchesObjectType(scrubbed.item, 'song')).toBe(true)

    const saneSkip = shouldTriggerSane({
      result: {
        outcome: 'need_a_clue',
        topPick: null,
        alsoPossible: [],
        totalRankedCount: 0,
        clue: '悲伤的歌曲'
      },
      online: true,
      hasCompleter: true,
      skip: true,
      keywordLeaderProtected: false
    })
    expect(saneSkip.trigger).toBe(false)
    expect(saneSkip.reason).toBe('caller_skip')

    const sadParsed = mapLlmProposalToParsedClue(
      '悲伤的歌曲',
      {
        intent: 'recall',
        objectTypes: ['song'],
        contentTerms: ['悲伤', '歌曲'],
        bridgeTerms: ['sad', 'song'],
        fitContext: []
      },
      NOW_MS
    )
    expect(sadParsed.fitContext?.some(p => p.includes('悲伤'))).toBe(true)

    const fitText = serializeFitCandidateText(apple)
    expect(fitText).toContain('听歌同步')
  })

  it('动词对偶集合一致回归锁', () => {
    const movies = [
      bookmark({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00b0',
        title: '星际穿越 电影',
        url: 'https://example.com/interstellar',
        tags: ['video']
      }),
      bookmark({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00b1',
        title: '盗梦空间 电影',
        url: 'https://example.com/inception',
        tags: ['video']
      }),
      bookmark({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00b2',
        title: '无关食谱',
        url: 'https://example.com/recipe',
        tags: []
      })
    ]
    const watched = mapLlmProposalToParsedClue(
      '前几天看过的电影',
      {
        intent: 'recall',
        objectTypes: ['video'],
        timeLabel: 'recent',
        contentTerms: ['看过', '电影'],
        bridgeTerms: ['watched', 'movie']
      },
      NOW_MS
    )
    const collected = mapLlmProposalToParsedClue(
      '收藏过的电影',
      {
        intent: 'recall',
        objectTypes: ['video'],
        contentTerms: ['收藏', '电影'],
        bridgeTerms: ['collected', 'movie']
      },
      NOW_MS
    )
    expect(watched.contentTerms).toEqual(['电影'])
    expect(collected.contentTerms).toEqual(['电影'])
    const a = recallByKeywordWithParsedClue(movies, '前几天看过的电影', {
      nowMs: NOW_MS,
      parsed: watched
    })
    const b = recallByKeywordWithParsedClue(movies, '收藏过的电影', {
      nowMs: NOW_MS,
      parsed: collected
    })
    expect(new Set(rankedIds(a))).toEqual(new Set(rankedIds(b)))
    expect(rankedIds(a).length).toBeGreaterThan(0)
    expect(rankedIds(a)).not.toContain(movies[2]!.id)
  })
})

describe('纠错九 · video 保护 / blob 去 keywords / 标题类强出口', () => {
  function noiseCorpus(count: number, idBase: number): MemoryItem[] {
    return Array.from({ length: count }, (_, i) =>
      bookmark({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${(0xcccc0000 + idBase + i).toString(16).padStart(12, '0')}`,
        title: `noise filler digest ${idBase}-${i}`,
        url: `https://example.com/noise-${idBase}-${i}`
      })
    )
  }

  it('X-07：复仇者联盟4 无视频字面有 summary；merge 后仍 video 且 type 硬门 + top_pick', () => {
    const raw = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00d1',
      title: '复仇者联盟4',
      url: 'https://example.com/avengers-endgame',
      tags: ['video', 'bookmark']
    })
    const withSummary = {
      ...raw,
      clues: {
        ...raw.clues,
        summary: '终局之战剧情梗概，片名不含电影字样',
        tags: ['video', 'bookmark']
      }
    }
    const merged = mergeEnrichmentIntoMemoryItem(withSummary)
    expect(merged.item.clues.tags).toContain('video')
    expect(memoryItemMatchesObjectTypeForHardGate(merged.item, 'video')).toBe(true)

    const items = [...noiseCorpus(99, 0xd100), merged.item]
    const parsed = mapLlmProposalToParsedClue(
      '超级英雄那部电影',
      {
        intent: 'recall',
        objectTypes: ['video'],
        contentTerms: ['超级英雄', '电影'],
        bridgeTerms: ['复仇者', 'avengers', 'marvel']
      },
      NOW_MS
    )
    const bridgeTerms = parsed.bridgeTerms ?? []
    const { termDocumentFrequency, corpusDocumentCount } = buildContentTermDocumentFrequency(
      items,
      parsed.contentTerms,
      bridgeTerms
    )
    const result = buildRecallResult(
      '超级英雄那部电影',
      [
        {
          item: merged.item,
          score: RECALL_TOP_PICK_MIN_SCORE + 12,
          matchedFields: ['title']
        }
      ],
      {
        contentTerms: parsed.contentTerms,
        bridgeTerms,
        termDocumentFrequency,
        corpusDocumentCount,
        strongSemanticItemIds: new Set([merged.item.id]),
        typeAnchor: 'video',
        objectTypes: ['video'],
        matchesObjectType: memoryItemMatchesObjectType,
        matchesObjectTypeForHardGate: memoryItemMatchesObjectTypeForHardGate,
        typeHardGateApplied: true
      }
    )
    expect(result.outcome).toBe('top_pick')
    expect(result.topPick?.item.id).toBe(merged.item.id)
  })

  it('Lyria：存量 keywords song 残留 merge 清；QQ音乐 song 硬门仍为 true', () => {
    const lyriaBase = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00d2',
      title: 'Lyria generative music studio',
      url: 'https://lyria.example.com/studio',
      tags: ['page', 'bookmark']
    })
    const lyriaDirty = {
      ...lyriaBase,
      clues: {
        ...lyriaBase.clues,
        keywords: ['song', 'music', 'studio'],
        summary: 'Generative audio tool, not a track'
      }
    }
    const scrubbed = mergeEnrichmentIntoMemoryItem(lyriaDirty)
    expect(scrubbed.item.clues.tags).not.toContain('song')
    expect(scrubbed.item.clues.keywords).not.toContain('song')
    expect(memoryItemMatchesObjectType(scrubbed.item, 'song')).toBe(false)

    const qq = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00d8',
      title: 'QQ音乐 - 温柔',
      url: 'https://y.qq.com/n/song/001',
      tags: ['song']
    })
    expect(memoryItemMatchesObjectType(qq, 'song')).toBe(true)
  })

  it('XN-27 absent=1 混脚本：健身房 df=0 计划 df=3 → strongSemantic 仍零卡；冰岛/FZ-04/附注找回对偶', () => {
    const wall = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00d3',
      title: 'Wall sits',
      text: 'Office chair ergonomics.'
    })
    const withNote = {
      ...wall,
      clues: { ...wall.clues, note: 'draft training plan for next week' }
    }
    const iceland = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00d4',
      title: 'Iceland volcano eruption field notes',
      text: 'Ridge diary.'
    })
    const contentTerms = ['健身房', '力量训练', '计划']
    const bridgeTerms = ['gym', 'strength', 'training', 'plan']
    const planNoise = [
      bookmark({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00d5',
        title: '下周训练计划模板',
        url: 'https://example.com/plan-a'
      }),
      bookmark({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00db',
        title: '季度计划草案',
        url: 'https://example.com/plan-b'
      }),
      bookmark({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00dc',
        title: '阅读计划清单',
        url: 'https://example.com/plan-c'
      })
    ]
    const items = [...noiseCorpus(94, 0xd300), withNote, iceland, ...planNoise]
    const { termDocumentFrequency, corpusDocumentCount } = buildContentTermDocumentFrequency(
      items,
      contentTerms,
      bridgeTerms
    )
    expect(termDocumentFrequency.get('健身房') ?? 0).toBe(0)
    expect(termDocumentFrequency.get('力量训练') ?? 0).toBe(0)
    expect(termDocumentFrequency.get('计划') ?? 0).toBeGreaterThanOrEqual(1)
    expect(
      itemHasStrongDeliveryCorroboration(withNote, contentTerms, undefined, {
        bridgeTerms,
        termDocumentFrequency,
        corpusDocumentCount,
        strongSemanticItemIds: new Set([withNote.id])
      })
    ).toBe(false)

    const riemann = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00d6',
      title: 'Riemann hypothesis primer number theory',
      url: 'https://example.com/riemann'
    })
    const riemannItems = [...noiseCorpus(99, 0xd400), riemann]
    const rhContent = ['黎曼', '猜想', '数论']
    const rhBridge = ['riemann', 'hypothesis', 'primer', 'manifold', 'topology']
    const rhDf = buildContentTermDocumentFrequency(riemannItems, rhContent, rhBridge)
    expect(
      itemHasStrongDeliveryCorroboration(riemann, rhContent, undefined, {
        bridgeTerms: rhBridge,
        termDocumentFrequency: rhDf.termDocumentFrequency,
        corpusDocumentCount: rhDf.corpusDocumentCount
      })
    ).toBe(true)

    const iceContent = ['冰岛', '火山', '喷发']
    const iceBridge = ['iceland', 'volcano', 'eruption']
    const iceDf = buildContentTermDocumentFrequency(
      [...noiseCorpus(99, 0xd500), iceland],
      iceContent,
      iceBridge
    )
    expect(
      itemHasStrongDeliveryCorroboration(iceland, iceContent, undefined, {
        bridgeTerms: iceBridge,
        termDocumentFrequency: iceDf.termDocumentFrequency,
        corpusDocumentCount: iceDf.corpusDocumentCount
      })
    ).toBe(true)

    const noteOnly = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00d7',
      title: '随笔',
      text: '无关正文。'
    })
    const annotated = {
      ...noteOnly,
      clues: { ...noteOnly.clues, note: '北极熊科考站补给清单' }
    }
    const polarTerms = ['北极熊', '科考站']
    const polarNoise = [
      bookmark({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00d9',
        title: '北极熊迁徙纪录片摘要',
        url: 'https://example.com/polar-bear'
      }),
      bookmark({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00da',
        title: '南极科考站后勤',
        url: 'https://example.com/station'
      }),
      ...noiseCorpus(97, 0xd600)
    ]
    const polarDf = buildContentTermDocumentFrequency([...polarNoise, annotated], polarTerms, [])
    expect(computeDistinctiveContentMeta(polarTerms, polarDf).absentDistinctiveCount).toBe(0)
    expect(
      itemHasStrongDeliveryCorroboration(annotated, polarTerms, undefined, {
        termDocumentFrequency: polarDf.termDocumentFrequency,
        corpusDocumentCount: polarDf.corpusDocumentCount,
        noteHint: true
      })
    ).toBe(true)
    const polarResult = buildRecallResult(
      '附注里写的北极熊科考站',
      [
        {
          item: annotated,
          score: RECALL_TOP_PICK_MIN_SCORE + 8,
          matchedFields: ['note']
        }
      ],
      {
        contentTerms: polarTerms,
        termDocumentFrequency: polarDf.termDocumentFrequency,
        corpusDocumentCount: polarDf.corpusDocumentCount,
        noteHint: true
      }
    )
    expect(polarResult.outcome).toBe('top_pick')
  })
})

describe('纠错八 · Lyria 三穿透 / absent 分桶 / fit 序列化', () => {
  it('规则路径「悲伤的歌曲」→ fitContext 含悲伤', () => {
    const parsed = parseRecallClue('悲伤的歌曲', { nowMs: NOW_MS })
    expect(parsed.typeAnchor).toBe('song')
    expect(parsed.contentTerms).toEqual([])
    expect(parsed.fitContext?.some(p => p.includes('悲伤'))).toBe(true)
  })

  it('存量 song+page+summary scrub 后仅留 page；读 song 为 false', () => {
    const dirty = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00c0',
      title: 'Lyria generative music studio',
      url: 'https://lyria.example.com/studio',
      tags: ['song', 'page', 'bookmark']
    })
    dirty.clues.summary = 'Generative audio tool, not a track'
    const scrubbed = mergeEnrichmentIntoMemoryItem(dirty)
    expect(scrubbed.changed).toBe(true)
    expect(scrubbed.item.clues.tags).not.toContain('song')
    expect(scrubbed.item.clues.tags).toContain('page')
    expect(memoryItemMatchesObjectType(scrubbed.item, 'song')).toBe(false)
  })

  it('双语单概念缺席计 1：superhero+超级英雄；XN-27 纯中文三核仍 absent=3', () => {
    const bilingual = computeDistinctiveContentMeta(['superhero', '超级英雄'], {
      termDocumentFrequency: new Map([
        ['superhero', 0],
        ['超级英雄', 0]
      ]),
      corpusDocumentCount: 100
    })
    expect(bilingual.absentDistinctiveCount).toBe(1)

    const mono = computeDistinctiveContentMeta(['健身房', '力量训练', '计划'], {
      termDocumentFrequency: new Map([
        ['健身房', 0],
        ['力量训练', 0],
        ['计划', 0]
      ]),
      corpusDocumentCount: 100
    })
    expect(mono.absentDistinctiveCount).toBe(3)
  })

  it('长 URL 书签 fit 序列化：summary 置顶可见', () => {
    const longUrl = `https://example.com/${'segment/'.repeat(40)}track`
    const item = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00c1',
      title: '晴天',
      url: longUrl,
      tags: ['song', 'bookmark']
    })
    const withSummary = {
      ...item,
      clues: {
        ...item.clues,
        summary: 'Jay Chou rainy-day track synopsis for fit rerank.'
      }
    }
    const fitText = serializeFitCandidateText(withSummary)
    expect(fitText).toContain('Jay Chou rainy-day track synopsis for fit rerank.')
    expect(fitText.length).toBeGreaterThan(20)
  })
})

describe('纠错十 · 小库 CJK 开门 / content 严格过半 / bridge 对称 / 英文小库护栏', () => {
  function neg07WeakTitle() {
    return excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00e0',
      title: '记忆模型文本报道摘要',
      text: '通用架构笔记，与地质灾害无关。'
    })
  }

  function neg07Df(nDoc: number) {
    return {
      nDoc,
      termDocumentFrequency: new Map([
        ['冰岛', 0],
        ['火山', 0],
        ['喷发', 0],
        ['预测', Math.min(2, nDoc - 1)],
        ['模型', Math.min(2, nDoc - 1)]
      ])
    }
  }

  function expectNeg07NoMatch(
    weak: ReturnType<typeof neg07WeakTitle>,
    contentTerms: string[],
    df: ReturnType<typeof neg07Df>,
    extra?: { bridgeTerms?: string[] }
  ) {
    expect(
      itemHasStrongDeliveryCorroboration(weak, contentTerms, undefined, {
        termDocumentFrequency: df.termDocumentFrequency,
        corpusDocumentCount: df.nDoc,
        ...(extra?.bridgeTerms ? { bridgeTerms: extra.bridgeTerms } : {})
      })
    ).toBe(false)
    const result = buildRecallResult(
      '讲冰岛火山喷发预测模型的那篇报道',
      [
        {
          item: weak,
          score: RECALL_TOP_PICK_MIN_SCORE + 14,
          matchedFields: ['title']
        }
      ],
      {
        contentTerms,
        termDocumentFrequency: df.termDocumentFrequency,
        corpusDocumentCount: df.nDoc,
        ...(extra?.bridgeTerms ? { bridgeTerms: extra.bridgeTerms } : {})
      }
    )
    expect(result.outcome).toBe('no_match')
    expect(rankedIds(result)).toEqual([])
  }

  it('NEG-07 nDoc=100：五核仅中伴随词 → no_match', () => {
    const contentTerms = ['冰岛', '火山', '喷发', '预测', '模型']
    expectNeg07NoMatch(neg07WeakTitle(), contentTerms, neg07Df(100))
  })

  it('NEG-07 nDoc=100：四核平票仅中伴随词 → no_match', () => {
    const contentTerms = ['冰岛', '火山', '喷发', '模型']
    const df = {
      nDoc: 100,
      termDocumentFrequency: new Map([
        ['冰岛', 0],
        ['火山', 0],
        ['喷发', 0],
        ['模型', 2]
      ])
    }
    expectNeg07NoMatch(neg07WeakTitle(), contentTerms, df)
  })

  it('NEG-07 bridge：content 双缺席 + bridge 仅单命中 → no_match', () => {
    const weak = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00e1',
      title: '记忆模型综述',
      text: '无关。'
    })
    const contentTerms = ['冰岛', '火山', '喷发']
    const bridgeTerms = ['iceland', 'volcano', 'eruption', 'model', 'forecast']
    const nDoc = 100
    const termDocumentFrequency = new Map([
      ['冰岛', 0],
      ['火山', 0],
      ['喷发', 0],
      ['iceland', 0],
      ['volcano', 0],
      ['eruption', 0],
      ['model', 2],
      ['forecast', 2]
    ])
    expect(
      itemHasStrongDeliveryCorroboration(weak, contentTerms, undefined, {
        bridgeTerms,
        termDocumentFrequency,
        corpusDocumentCount: nDoc,
        strongSemanticItemIds: new Set([weak.id])
      })
    ).toBe(false)
  })

  it('NEG-07 nDoc=24 小库：CJK 多核开门 + 严格过半 → no_match', () => {
    const contentTerms = ['冰岛', '火山', '喷发', '预测', '模型']
    expectNeg07NoMatch(neg07WeakTitle(), contentTerms, neg07Df(24))
  })

  it('XN-21 对照：nDoc=24 英文三核不开 CJK coverage 门（护栏仅计数）', () => {
    const contentTerms = ['gym', 'strength', 'plan']
    const nDoc = 24
    const cjkAbsent = 0
    expect(shouldApplyContentCoverageStrongGate(nDoc, contentTerms.length, cjkAbsent)).toBe(false)
    expect(
      minDistinctiveCompactHitsForStrongDelivery(contentTerms.length, 2, nDoc, cjkAbsent)
    ).toBe(1)
  })

  it('nDoc=29 英文 dpr 单核 1 票 → top_pick（小库不开 coverage 门）', () => {
    const hit = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00e3',
      title: 'Dense Passage Retrieval for Open-Domain QA',
      url: 'https://papers.example.com/abs/2004.04906-dpr'
    })
    const fillers = Array.from({ length: 28 }, (_, i) =>
      bookmark({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${(0xe300 + i).toString(16).padStart(12, '0')}`,
        title: `filler digest ${i}`,
        url: `https://example.com/fill-${i}`
      })
    )
    const items = [...fillers, hit]
    const contentTerms = ['dpr', 'dense', 'passage', 'retrieval']
    const { termDocumentFrequency, corpusDocumentCount } = buildContentTermDocumentFrequency(
      items,
      contentTerms,
      []
    )
    expect(corpusDocumentCount).toBe(29)
    expect(
      itemHasStrongDeliveryCorroboration(hit, contentTerms, undefined, {
        termDocumentFrequency,
        corpusDocumentCount
      })
    ).toBe(true)
    const result = buildRecallResult(
      'that old DPR paper',
      [{ item: hit, score: RECALL_TOP_PICK_MIN_SCORE + 10, matchedFields: ['title'] }],
      { contentTerms, termDocumentFrequency, corpusDocumentCount }
    )
    expect(result.outcome).toBe('top_pick')
    expect(result.topPick?.item.id).toBe(hit.id)
  })
})

describe('纠错十一 · enrichment 类型证据 / 回填 v13', () => {
  const songClueParsed = (clue: string) =>
    mapLlmProposalToParsedClue(
      clue,
      {
        intent: 'recall',
        objectTypes: ['song'],
        contentTerms: ['悲伤', '歌曲'],
        bridgeTerms: ['sad', 'song']
      },
      NOW_MS
    )

  it('Gmail 型 [video,song] 无媒体实证：消解后不含 song，不进歌曲池', () => {
    const gmail = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00f0',
      title: 'Order tracking email',
      text: 'Your package tracking number is 1Z999AA10123456784.',
      tags: ['video', 'song', 'shipping']
    })
    gmail.clues.summary = 'Gmail thread about delivery status, not media.'
    const scrubbed = mergeEnrichmentIntoMemoryItem(gmail)
    expect(scrubbed.item.clues.tags).not.toContain('song')
    expect(scrubbed.item.clues.tags).not.toContain('video')
    expect(scrubbed.item.clues.tags).toContain('shipping')

    const mayday = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00f1',
      title: '五月天 - 温柔',
      url: 'https://music.example.com/mayday',
      tags: ['song']
    })
    const result = recallByKeywordWithParsedClue([scrubbed.item, mayday], '悲伤的歌曲', {
      nowMs: NOW_MS,
      parsed: songClueParsed('悲伤的歌曲')
    })
    expect(result.outcome).toBe('top_pick')
    expect(result.topPick?.item.id).toBe(mayday.id)
    expect(rankedIds(result)).not.toContain(gmail.id)
  })

  it('五月天型 [song,video] 含音乐 surface：保留 song，歌曲池居首', () => {
    const maydayExcerpt = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00f2',
      title: '温柔 - 五月天 · QQ音乐',
      text: '页面歌词与专辑信息（摘录不含音乐字样）。',
      tags: ['song', 'video', 'mandopop']
    })
    maydayExcerpt.clues.summary = '听歌曲目页：温柔，五月天。'
    const scrubbed = mergeEnrichmentIntoMemoryItem(maydayExcerpt)
    expect(scrubbed.item.clues.tags).toContain('song')
    expect(scrubbed.item.clues.tags).not.toContain('video')
    expect(scrubbed.item.clues.tags).toContain('mandopop')

    const noise = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00f3',
      title: 'Lyria generative studio',
      url: 'https://lyria.example.com/',
      tags: []
    })
    const result = recallByKeywordWithParsedClue([scrubbed.item, noise], '悲伤的歌曲', {
      nowMs: NOW_MS,
      parsed: songClueParsed('悲伤的歌曲')
    })
    expect(result.topPick?.item.id).toBe(scrubbed.item.id)
  })

  it('歌词创作型：主题 tag + 末尾规则 song 无实证 → scrub song，主题保留', () => {
    const lyrics = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00f4',
      title: 'First principles for writing lyrics',
      text: 'How to outline themes before drafting lines.',
      tags: ['craft', 'writing', 'lyrics', 'hooks', 'chorus', 'song']
    })
    lyrics.clues.summary = 'Blog post on lyric-writing craft, not a track listing.'
    const scrubbed = mergeEnrichmentIntoMemoryItem(lyrics)
    expect(scrubbed.item.clues.tags).not.toContain('song')
    expect(scrubbed.item.clues.tags).toEqual(
      expect.arrayContaining(['craft', 'writing', 'lyrics', 'hooks', 'chorus'])
    )
    expect(detectObjectTypesFromText(lyrics.clues.title ?? '')).not.toContain('song')
  })

  it('单 [article] + summary 不被 scrub', () => {
    const item = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00f5',
      title: '复仇者联盟4',
      url: 'https://example.com/avengers',
      tags: ['article', 'bookmark']
    })
    item.clues.summary = '终局之战剧情梗概'
    const scrubbed = mergeEnrichmentIntoMemoryItem(item)
    expect(scrubbed.item.clues.tags).toContain('article')
  })

  it('单 song + summary 真歌保留', () => {
    const item = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00f6',
      title: 'Apple Music - 晴天',
      url: 'https://music.apple.com/song/qingtian',
      tags: ['song', 'bookmark']
    })
    item.clues.summary = '听歌曲目页：晴天，周杰伦'
    const scrubbed = mergeEnrichmentIntoMemoryItem(item)
    expect(scrubbed.item.clues.tags).toContain('song')
    expect(memoryItemMatchesObjectType(scrubbed.item, 'song')).toBe(true)
  })

  it('未 enrich 仅音乐 surface：clueOnly 不规则钉 song（纠错十九 · S3）', () => {
    const qq = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa00f7',
      title: 'QQ音乐 - 温柔',
      url: 'https://y.qq.com/n/ryqq/songDetail/001',
      tags: []
    })
    const merged = mergeEnrichmentIntoMemoryItem({
      ...qq,
      clues: { ...qq.clues, tags: [], keywords: [], entities: [] }
    })
    expect(merged.item.clues.tags).not.toContain('song')
  })

  it('歌词 surface 仅 clueOnly，正文 enrichment 不因「歌词」误钉 song', () => {
    expect(detectObjectTypesFromText('歌词创作的第一原则')).not.toContain('song')
  })
})

describe('纠错十二 · 交付门 / 回填 v14 / 云 pull scrub', () => {
  it('Gmail 型单 song + summary 无主题无实证 → scrub', () => {
    const gmailSongOnly = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0100',
      title: 'FedEx delivery update',
      text: 'Package status changed; no media.',
      tags: ['song', 'shipping'],
      dirtySongTag: true,
      summary: 'Shipping notification thread, not audio.'
    })
    const scrubbed = mergeEnrichmentIntoMemoryItem(gmailSongOnly)
    expect(scrubbed.item.clues.tags).not.toContain('song')
    expect(scrubbed.item.clues.tags).toContain('shipping')
  })

  it('云 pull 仿真：scrubMemoryItemsForPersist 清旧 song tag，不复活', () => {
    const remote = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0101',
      title: 'Invoice #4412',
      text: 'Payment due next week.',
      tags: ['song', 'billing'],
      dirtySongTag: true,
      summary: 'Billing email snippet without music cues.'
    })
    const [persisted] = scrubMemoryItemsForPersist([remote])
    expect(persisted!.clues.tags).not.toContain('song')
    expect(persisted!.clues.tags).toContain('billing')
  })

  it('回填版本 v14', () => {
    expect(MEMORY_ENRICHMENT_BACKFILL_VERSION).toBe(14)
  })

  it('情歌剥空：失恋 bridge 不回灌 content/bridge（与 X-04 同通道）', () => {
    const parsed = mapLlmProposalToParsedClue(
      '找首失恋的情歌',
      {
        intent: 'recall',
        objectTypes: ['song'],
        contentTerms: ['失恋', '情歌'],
        bridgeTerms: ['heartbreak', 'love song', '失恋']
      },
      NOW_MS
    )
    expect(parsed.contentTerms).toEqual([])
    expect(parsed.bridgeTerms ?? []).toEqual([])
    expect(parsed.fitContext?.some(p => p.includes('失恋'))).toBe(true)
  })

  it('纯约束邻域：无实证 song 摘录降序；五月天型实证摘录可居书签前', () => {
    const songBm = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0102',
      title: '温柔 · 五月天',
      url: 'https://music.example.com/wenrou',
      tags: ['song']
    })
    const staleTag = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0103',
      title: '失恋碎碎念',
      text: '分手心情随笔',
      tags: ['song', 'diary']
    })
    staleTag.clues.summary = 'Personal diary about breakup, not a track page.'
    const maydayGood = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0104',
      title: '温柔 - 五月天',
      text: '摘录正文无关音乐字样',
      tags: ['song', 'mandopop']
    })
    maydayGood.clues.summary = '听歌曲目页：温柔，五月天。'
    const staleScrub = mergeEnrichmentIntoMemoryItem(staleTag).item
    const maydayScrub = mergeEnrichmentIntoMemoryItem(maydayGood).item
    expect(staleScrub.clues.tags).not.toContain('song')

    const parsed = parseRecallClue('悲伤的歌曲', { nowMs: NOW_MS })
    const demote = recallByKeywordWithParsedClue([staleScrub, songBm], '悲伤的歌曲', {
      nowMs: NOW_MS,
      parsed
    })
    expect(demote.topPick?.item.id).toBe(songBm.id)

    const nonSongBm = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0107',
      title: '午后随笔',
      url: 'https://example.com/essay',
      tags: ['article']
    })
    const keep = recallByKeywordWithParsedClue([maydayScrub, nonSongBm], '悲伤的歌曲', {
      nowMs: NOW_MS,
      parsed
    })
    expect(keep.topPick?.item.id).toBe(maydayScrub.id)
    expect(rankedIds(keep)).toContain(maydayScrub.id)
  })

  it('bridge 扩词 nDoc=100：2 区分性紧凑放行；1 仍拦；多核缺席不单桥+语义', () => {
    const fillers = Array.from({ length: 99 }, (_, i) =>
      bookmark({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${(0xf000 + i).toString(16).padStart(12, '0')}`,
        title: `noise digest ${i}`,
        url: `https://example.com/n-${i}`
      })
    )
    const target = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0105',
      title: 'Polar aurora expedition log',
      url: 'https://example.com/aurora-log'
    })
    const corpus = [...fillers, target]
    const contentTerms = ['冰岛', '火山', '喷发']
    // 纠错十八：纯跨语言全员缺席不抬 minBridgeHits；双桥标题过
    const bridgeMany = ['aurora', 'expedition', 'polar', 'arctic', 'glacier']
    const dfPack = buildContentTermDocumentFrequency(corpus, contentTerms, bridgeMany)
    expect(dfPack.corpusDocumentCount).toBe(100)
    expect(
      allDistinctiveContentTermsAbsentInCorpus(contentTerms, {
        termDocumentFrequency: dfPack.termDocumentFrequency,
        corpusDocumentCount: dfPack.corpusDocumentCount
      })
    ).toBe(true)
    const minBridge = minDistinctiveBridgeCompactHitsForStrongDelivery(bridgeMany, {
      termDocumentFrequency: dfPack.termDocumentFrequency,
      corpusDocumentCount: dfPack.corpusDocumentCount,
      contentAbsentDistinctiveCount: 3,
      allContentDistinctiveAbsent: true
    })
    expect(minBridge).toBe(2)
    expect(
      itemHasStrongDeliveryCorroboration(target, contentTerms, undefined, {
        bridgeTerms: bridgeMany,
        termDocumentFrequency: dfPack.termDocumentFrequency,
        corpusDocumentCount: dfPack.corpusDocumentCount,
        strongSemanticItemIds: new Set([target.id])
      })
    ).toBe(true)
    const weakBridgeHit = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa0106',
      title: 'Iceland tourism brochure',
      url: 'https://example.com/iceland-brochure'
    })
    expect(
      itemHasStrongDeliveryCorroboration(weakBridgeHit, contentTerms, undefined, {
        bridgeTerms: bridgeMany,
        termDocumentFrequency: dfPack.termDocumentFrequency,
        corpusDocumentCount: dfPack.corpusDocumentCount,
        strongSemanticItemIds: new Set([weakBridgeHit.id])
      })
    ).toBe(false)
  })
})

describe('纠错十三 · bridge 缺席核标题类计票（XN-27 附注凑票 / 泄漏对偶）', () => {
  it('缺席核下 bridge 强出口：标题类计票、禁 note 凑满门槛', () => {
    const fillers = Array.from({ length: 99 }, (_, i) =>
      bookmark({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${(0x1300 + i).toString(16).padStart(12, '0')}`,
        title: `corpus filler ${i}`,
        url: `https://example.com/fill-${i}`
      })
    )
    const contentTerms = ['冰岛', '火山', '喷发']
    const bridgeTerms = ['iceland', 'volcano', 'eruption', 'strength', 'training', 'plan']

    // ① XN-27：title=Wall sits，note 含 training+plan，summary 空 → 强出口 false
    const wall = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1300',
      title: 'Wall sits',
      text: 'Office chair ergonomics.'
    })
    const xn27 = { ...wall, clues: { ...wall.clues, note: 'draft training plan for next week' } }
    const xn27Corpus = [...fillers, xn27]
    const xn27Df = buildContentTermDocumentFrequency(xn27Corpus, contentTerms, bridgeTerms)
    expect(xn27Df.corpusDocumentCount).toBe(100)
    expect(
      computeDistinctiveContentMeta(contentTerms, xn27Df).absentDistinctiveCount
    ).toBeGreaterThanOrEqual(1)
    expect(
      itemHasStrongDeliveryCorroboration(xn27, contentTerms, undefined, {
        bridgeTerms,
        termDocumentFrequency: xn27Df.termDocumentFrequency,
        corpusDocumentCount: xn27Df.corpusDocumentCount,
        strongSemanticItemIds: new Set([xn27.id])
      })
    ).toBe(false)

    // ② 泄漏：summary 仅 1 个 bridge，note 再撞 1 个 → 全字段 2 票仍 false
    const leakBase = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1301',
      title: 'Weekly status',
      text: 'Unrelated body.'
    })
    leakBase.clues.summary = 'strength recap only'
    const leak = { ...leakBase, clues: { ...leakBase.clues, note: 'archive plan draft' } }
    const leakDf = buildContentTermDocumentFrequency([...fillers, leak], contentTerms, bridgeTerms)
    expect(
      itemHasStrongDeliveryCorroboration(leak, contentTerms, undefined, {
        bridgeTerms,
        termDocumentFrequency: leakDf.termDocumentFrequency,
        corpusDocumentCount: leakDf.corpusDocumentCount,
        strongSemanticItemIds: new Set([leak.id])
      })
    ).toBe(false)

    // ③ FZ-04：标题三撞凑满 bridge absent 覆盖门槛 → true
    const riemann = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1302',
      title: 'Riemann hypothesis primer number theory',
      url: 'https://example.com/riemann-hypothesis'
    })
    const rhContent = ['黎曼', '猜想', '数论']
    const rhBridge = ['riemann', 'hypothesis', 'primer', 'manifold', 'topology']
    const rhDf = buildContentTermDocumentFrequency([...fillers, riemann], rhContent, rhBridge)
    expect(
      itemHasStrongDeliveryCorroboration(riemann, rhContent, undefined, {
        bridgeTerms: rhBridge,
        termDocumentFrequency: rhDf.termDocumentFrequency,
        corpusDocumentCount: rhDf.corpusDocumentCount
      })
    ).toBe(true)

    // ④ 冰岛型：标题高覆盖三核 → true
    const iceland = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1303',
      title: 'Iceland volcano eruption field notes',
      text: 'Ridge diary.'
    })
    const iceBridge = ['iceland', 'volcano', 'eruption']
    const iceDf = buildContentTermDocumentFrequency([...fillers, iceland], contentTerms, iceBridge)
    expect(
      itemHasStrongDeliveryCorroboration(iceland, contentTerms, undefined, {
        bridgeTerms: iceBridge,
        termDocumentFrequency: iceDf.termDocumentFrequency,
        corpusDocumentCount: iceDf.corpusDocumentCount
      })
    ).toBe(true)

    // ⑤ absent=0 附注找回 → true（计票仍含 note）
    const noteOnly = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1304',
      title: '随笔',
      text: '无关正文。'
    })
    const annotated = {
      ...noteOnly,
      clues: { ...noteOnly.clues, note: '北极熊科考站补给清单' }
    }
    const polarTerms = ['北极熊', '科考站']
    const polarFillers = Array.from({ length: 97 }, (_, i) =>
      bookmark({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${(0x1310 + i).toString(16).padStart(12, '0')}`,
        title: `polar filler ${i}`,
        url: `https://example.com/polar-fill-${i}`
      })
    )
    const polarNoise = [
      bookmark({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1305',
        title: '北极熊迁徙纪录片摘要',
        url: 'https://example.com/polar-bear'
      }),
      bookmark({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1306',
        title: '南极科考站后勤',
        url: 'https://example.com/station'
      }),
      ...polarFillers
    ]
    const polarDf = buildContentTermDocumentFrequency([...polarNoise, annotated], polarTerms, [])
    expect(computeDistinctiveContentMeta(polarTerms, polarDf).absentDistinctiveCount).toBe(0)
    expect(
      itemHasStrongDeliveryCorroboration(annotated, polarTerms, undefined, {
        termDocumentFrequency: polarDf.termDocumentFrequency,
        corpusDocumentCount: polarDf.corpusDocumentCount,
        noteHint: true
      })
    ).toBe(true)
  })
})

describe('纠错十四 · 覆盖率可达 / 跨语言单桥 / 0.45 标题豁免', () => {
  const fillers = (offset: number, count: number) =>
    Array.from({ length: count }, (_, i) =>
      bookmark({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${(offset + i).toString(16).padStart(12, '0')}`,
        title: `corpus filler ${offset + i}`,
        url: `https://example.com/fill-${offset + i}`
      })
    )

  it('① APA 型：apa 在库 + 中文 df=0 + 英文标题命中 → 强出口 true', () => {
    const apa = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1400',
      title: 'APA Formatting and Style Guide',
      url: 'https://owl.purdue.edu/owl/apa_style'
    })
    const corpus = [...fillers(0x1400, 99), apa]
    const contentTerms = ['apa', '引用格式']
    const dfPack = buildContentTermDocumentFrequency(corpus, contentTerms, [])
    expect(dfPack.corpusDocumentCount).toBe(100)
    expect(dfPack.termDocumentFrequency.get('apa') ?? 0).toBeGreaterThanOrEqual(1)
    expect(dfPack.termDocumentFrequency.get('引用格式') ?? 0).toBe(0)
    expect(
      itemHasStrongDeliveryCorroboration(apa, contentTerms, undefined, {
        termDocumentFrequency: dfPack.termDocumentFrequency,
        corpusDocumentCount: dfPack.corpusDocumentCount
      })
    ).toBe(true)
  })

  it('② 同脚本缺席 mars/colony：仅泛词命中 → false', () => {
    const weak = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1401',
      title: 'Space exploration overview',
      text: 'A long overview of missions, orbits, and launch windows without the target entities.'
    })
    const contentTerms = ['mars', 'colony']
    const dfPack = buildContentTermDocumentFrequency(
      [...fillers(0x1410, 100), weak],
      contentTerms,
      []
    )
    expect(dfPack.termDocumentFrequency.get('mars') ?? 0).toBe(0)
    expect(dfPack.termDocumentFrequency.get('colony') ?? 0).toBe(0)
    expect(
      itemHasStrongDeliveryCorroboration(weak, contentTerms, undefined, {
        termDocumentFrequency: dfPack.termDocumentFrequency,
        corpusDocumentCount: dfPack.corpusDocumentCount
      })
    ).toBe(false)
  })

  it('③④ 中文双词全 df=0：英文标题 bridge1 + strong；cos 0.50 交付、0.35 不交付', () => {
    const hit = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1402',
      title: 'Antarctica research station life',
      text: 'Field notes.'
    })
    const contentTerms = ['南极', '科考']
    const bridgeTerms = ['antarctica', 'station', 'life']
    const dfPack = buildContentTermDocumentFrequency(
      [...fillers(0x1420, 99), hit],
      contentTerms,
      bridgeTerms
    )
    expect(
      itemHasStrongDeliveryCorroboration(hit, contentTerms, undefined, {
        bridgeTerms,
        termDocumentFrequency: dfPack.termDocumentFrequency,
        corpusDocumentCount: dfPack.corpusDocumentCount,
        strongSemanticItemIds: new Set([hit.id])
      })
    ).toBe(true)

    const match: RecallMatch = {
      item: hit,
      score: RECALL_TOP_PICK_MIN_SCORE + 8,
      matchedFields: ['title']
    }
    const highCos = buildRecallResult('南极科考站生活', [match], {
      contentTerms,
      bridgeTerms,
      termDocumentFrequency: dfPack.termDocumentFrequency,
      corpusDocumentCount: dfPack.corpusDocumentCount,
      strongSemanticItemIds: new Set([hit.id]),
      semanticSimilarityById: new Map([[hit.id, 0.5]])
    })
    expect(highCos.outcome).not.toBe('no_match')

    const lowCos = buildRecallResult('南极科考站生活', [match], {
      contentTerms,
      bridgeTerms,
      termDocumentFrequency: dfPack.termDocumentFrequency,
      corpusDocumentCount: dfPack.corpusDocumentCount,
      semanticSimilarityById: new Map([[hit.id, 0.35]])
    })
    // 纠错十六：0.45 三通道 OR；双标题 bridge≥2 时低于 0.45 仍可 corroborated 交付
    expect(lowCos.outcome).not.toBe('no_match')

    const thinBridge = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1402b',
      title: 'Antarctica diary',
      text: 'Field notes.'
    })
    const thinMatch: RecallMatch = {
      item: thinBridge,
      score: RECALL_TOP_PICK_MIN_SCORE + 8,
      matchedFields: ['title']
    }
    const thinDf = buildContentTermDocumentFrequency(
      [...fillers(0x1420, 99), thinBridge],
      contentTerms,
      bridgeTerms
    )
    const blocked = buildRecallResult('南极科考站生活', [thinMatch], {
      contentTerms,
      bridgeTerms,
      termDocumentFrequency: thinDf.termDocumentFrequency,
      corpusDocumentCount: thinDf.corpusDocumentCount,
      semanticSimilarityById: new Map([[thinBridge.id, 0.35]])
    })
    expect(blocked.outcome).toBe('no_match')
  })

  it('⑤ 混合缺席 antarctica/station/guide：bridge1+cos0.52 → false', () => {
    const guide = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1403',
      title: 'Antarctic outreach brochure',
      url: 'https://example.com/antarctic-guide'
    })
    const contentTerms = ['南极', '科考站', '生活', '极地']
    const bridgeTerms = ['antarctica', 'station', 'guide']
    const lifeNoise = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1404',
      title: '都市生活周刊',
      url: 'https://example.com/urban-life'
    })
    const dfPack = buildContentTermDocumentFrequency(
      [...fillers(0x1430, 98), guide, lifeNoise],
      contentTerms,
      bridgeTerms
    )
    expect(dfPack.termDocumentFrequency.get('生活') ?? 0).toBeGreaterThanOrEqual(1)
    expect(
      computeDistinctiveContentMeta(contentTerms, dfPack).absentDistinctiveCount
    ).toBeGreaterThanOrEqual(1)
    expect(
      itemHasStrongDeliveryCorroboration(guide, contentTerms, undefined, {
        bridgeTerms,
        termDocumentFrequency: dfPack.termDocumentFrequency,
        corpusDocumentCount: dfPack.corpusDocumentCount,
        strongSemanticItemIds: new Set([guide.id])
      })
    ).toBe(false)
  })

  it('⑥ XN-27 型混脚本缺席：bridge1+strongSemantic 仍 false', () => {
    const wall = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1405',
      title: 'Wall sits',
      text: 'Office ergonomics.'
    })
    const withNote = {
      ...wall,
      clues: { ...wall.clues, note: 'draft training plan for next week' }
    }
    const contentTerms = ['健身房', '力量训练', '计划']
    const bridgeTerms = ['gym', 'strength', 'training', 'plan']
    const planNoise = Array.from({ length: 3 }, (_, i) =>
      bookmark({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${(0x1440 + i).toString(16).padStart(12, '0')}`,
        title: `训练计划模板 ${i}`,
        url: `https://example.com/plan-${i}`
      })
    )
    const dfPack = buildContentTermDocumentFrequency(
      [...fillers(0x1450, 96), withNote, ...planNoise],
      contentTerms,
      bridgeTerms
    )
    expect(dfPack.termDocumentFrequency.get('计划') ?? 0).toBeGreaterThanOrEqual(1)
    expect(
      itemHasStrongDeliveryCorroboration(withNote, contentTerms, undefined, {
        bridgeTerms,
        termDocumentFrequency: dfPack.termDocumentFrequency,
        corpusDocumentCount: dfPack.corpusDocumentCount,
        strongSemanticItemIds: new Set([withNote.id])
      })
    ).toBe(false)
  })
})

describe('纠错十五 · useBucketMin / 单桥 / 0.45 收紧 / X-06 / 短语', () => {
  const fillers = (offset: number, count: number) =>
    Array.from({ length: count }, (_, i) =>
      bookmark({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${(offset + i).toString(16).padStart(12, '0')}`,
        title: `corpus filler ${offset + i}`,
        url: `https://example.com/fill-${offset + i}`
      })
    )

  it('APA 混脚本 |D|=3：在库 apa + 全缺席中文桶不抬 minHits → 强出口 true', () => {
    const apa = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1500',
      title: 'APA Formatting and Style Guide',
      url: 'https://owl.purdue.edu/owl/apa_style'
    })
    const contentTerms = ['apa', 'style', '引用格式']
    const corpus = [...fillers(0x1500, 99), apa]
    const dfPack = buildContentTermDocumentFrequency(corpus, contentTerms, [])
    expect(dfPack.termDocumentFrequency.get('apa') ?? 0).toBeGreaterThanOrEqual(1)
    expect(dfPack.termDocumentFrequency.get('引用格式') ?? 0).toBe(0)
    expect(
      computeDistinctiveContentMeta(contentTerms, dfPack).distinctiveTotalCount
    ).toBeGreaterThanOrEqual(3)
    expect(
      minDistinctiveCompactHitsForStrongDelivery(
        3,
        computeDistinctiveContentMeta(contentTerms, dfPack).absentDistinctiveCount,
        dfPack.corpusDocumentCount,
        2,
        { contentTerms, termDocumentFrequency: dfPack.termDocumentFrequency }
      )
    ).toBe(1)
    expect(
      itemHasStrongDeliveryCorroboration(apa, contentTerms, undefined, {
        termDocumentFrequency: dfPack.termDocumentFrequency,
        corpusDocumentCount: dfPack.corpusDocumentCount
      })
    ).toBe(true)
  })

  it('mars 单脚本双缺席：仅泛词长正文 → false（对照 XN-27 栏）', () => {
    const weak = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1501',
      title: 'Space exploration overview',
      text: 'Missions and orbits without the named settlement targets in this overview paragraph.'
    })
    const contentTerms = ['mars', 'colony']
    const dfPack = buildContentTermDocumentFrequency(
      [...fillers(0x1510, 100), weak],
      contentTerms,
      []
    )
    expect(
      itemHasStrongDeliveryCorroboration(weak, contentTerms, undefined, {
        termDocumentFrequency: dfPack.termDocumentFrequency,
        corpusDocumentCount: dfPack.corpusDocumentCount
      })
    ).toBe(false)
  })

  it('蚂蚁三核全员缺席：单 bridge 标题 + 强语义 → true；XN-27 混合缺席单桥 → false', () => {
    const antDoc = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1502',
      title: 'Ant colony cooperation field notes',
      text: 'Short body.'
    })
    const contentTerms = ['蚂蚁', '群落', '分工']
    const bridgeTerms = ['ant', 'colony', 'cooperation']
    const dfPack = buildContentTermDocumentFrequency(
      [...fillers(0x1520, 99), antDoc],
      contentTerms,
      bridgeTerms
    )
    expect(
      allDistinctiveContentTermsAbsentInCorpus(contentTerms, {
        termDocumentFrequency: dfPack.termDocumentFrequency,
        corpusDocumentCount: dfPack.corpusDocumentCount
      })
    ).toBe(true)
    expect(
      itemHasStrongDeliveryCorroboration(antDoc, contentTerms, undefined, {
        bridgeTerms,
        termDocumentFrequency: dfPack.termDocumentFrequency,
        corpusDocumentCount: dfPack.corpusDocumentCount,
        strongSemanticItemIds: new Set([antDoc.id])
      })
    ).toBe(true)

    const wall = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1503',
      title: 'Wall sits',
      text: 'Office ergonomics.'
    })
    const xnContent = ['健身房', '力量训练', '计划']
    const xnBridge = ['gym', 'strength', 'training', 'plan']
    const planNoise = Array.from({ length: 3 }, (_, i) =>
      bookmark({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${(0x1530 + i).toString(16).padStart(12, '0')}`,
        title: `训练计划模板 ${i}`,
        url: `https://example.com/plan-${i}`
      })
    )
    const xnDf = buildContentTermDocumentFrequency(
      [...fillers(0x1540, 96), wall, ...planNoise],
      xnContent,
      xnBridge
    )
    expect(xnDf.termDocumentFrequency.get('计划') ?? 0).toBeGreaterThanOrEqual(1)
    expect(
      allDistinctiveContentTermsAbsentInCorpus(xnContent, {
        termDocumentFrequency: xnDf.termDocumentFrequency,
        corpusDocumentCount: xnDf.corpusDocumentCount
      })
    ).toBe(false)
    expect(
      itemHasStrongDeliveryCorroboration(wall, xnContent, undefined, {
        bridgeTerms: xnBridge,
        termDocumentFrequency: xnDf.termDocumentFrequency,
        corpusDocumentCount: xnDf.corpusDocumentCount,
        strongSemanticItemIds: new Set([wall.id])
      })
    ).toBe(false)
  })

  it('df=4/nDoc=100 低覆盖率词仍进区分核', () => {
    const contentTerms = ['alpha', 'beta', 'gamma', 'omega']
    const nDoc = 100
    const termDocumentFrequency = new Map([
      ['alpha', 40],
      ['beta', 40],
      ['gamma', 40],
      ['omega', 4]
    ])
    expect(
      selectDistinctiveContentTerms(contentTerms, {
        termDocumentFrequency,
        corpusDocumentCount: nDoc
      })
    ).toContain('omega')
  })

  it('长摘录：相邻多词短语过；单词偶撞仍拦', () => {
    const phraseBody = [
      'Packing lists, weather apps, tickets, laundry, hobbies. ',
      'The team discussed 南极科考站 logistics during a long unrelated weekend diary. ',
      'More filler about groceries and transit schedules without further polar terms.'
    ].join('')
    const phraseHit = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1508',
      title: 'Travel diary',
      text: phraseBody
    })
    const contentTerms = ['南极', '科考站']
    const phraseDf = buildContentTermDocumentFrequency(
      [...fillers(0x1550, 67), phraseHit],
      contentTerms,
      []
    )
    const phraseOpts = {
      termDocumentFrequency: phraseDf.termDocumentFrequency,
      corpusDocumentCount: phraseDf.corpusDocumentCount
    }
    expect(longBodyExactMultiContentPhraseHit(phraseHit, contentTerms, phraseOpts)).toBe(true)
    expect(
      buildRecallResult(
        '南极科考站长文',
        [{ item: phraseHit, score: 30, matchedFields: ['textExcerpt'] }],
        {
          contentTerms,
          ...phraseOpts
        }
      ).outcome
    ).toBe('top_pick')

    const singleBump = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1509',
      title: 'Weekend travel notes',
      text: [
        'A long diary about packing lists, weather apps, museum tickets, and weekend plans. ',
        'Someone mentioned 南极 in a footnote while describing a documentary on nature channels. ',
        'The rest of the page is about grocery shopping, laundry, and unrelated hobbies only.'
      ].join('')
    })
    expect(longBodyExactMultiContentPhraseHit(singleBump, ['南极'], phraseOpts)).toBe(false)
    expect(
      buildRecallResult(
        '南极科考站长文',
        [{ item: singleBump, score: 30, matchedFields: ['textExcerpt'] }],
        {
          contentTerms: ['南极'],
          ...phraseOpts
        }
      ).outcome
    ).toBe('no_match')
  })

  it('0.45 豁免须过 minHits；不足 minHits 的低 cos 仍拦', () => {
    const hit = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa150a',
      title: 'APA Formatting and Style Guide',
      url: 'https://owl.purdue.edu/owl/apa'
    })
    const contentTerms = ['apa', 'style', '引用格式']
    const dfPack = buildContentTermDocumentFrequency(
      [...fillers(0x1560, 99), hit],
      contentTerms,
      []
    )
    expect(
      itemPassesCorroboratedLowCosineDeliveryExemption(hit, contentTerms, 0.4, 0.45, {
        termDocumentFrequency: dfPack.termDocumentFrequency,
        corpusDocumentCount: dfPack.corpusDocumentCount
      })
    ).toBe(true)
    const weak = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa150b',
      title: 'Urban life weekly',
      url: 'https://example.com/urban'
    })
    expect(
      itemPassesCorroboratedLowCosineDeliveryExemption(weak, contentTerms, 0.4, 0.45, {
        termDocumentFrequency: dfPack.termDocumentFrequency,
        corpusDocumentCount: dfPack.corpusDocumentCount
      })
    ).toBe(false)
  })

  it('X-06：类型硬门池未满时 cos0.60 补 alsoPossible；cos0.58 不补', () => {
    const songA = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa150c',
      title: '五月天 - 温柔',
      url: 'https://music.example.com/a',
      tags: ['song']
    })
    const songB = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa150d',
      title: '成名在望 · live',
      url: 'https://music.example.com/b',
      tags: ['song']
    })
    const groups: RecallMatch[] = [
      { item: songA, score: RECALL_TOP_PICK_MIN_SCORE + 12, matchedFields: ['title'] },
      { item: songB, score: RECALL_TOP_PICK_MIN_SCORE + 4, matchedFields: ['title', 'tags'] }
    ]
    const withHigh = buildRecallResult('五月天的歌', groups, {
      contentTerms: ['五月天'],
      objectTypes: ['song'],
      typeAnchor: 'song',
      typeHardGateApplied: true,
      matchesObjectType: memoryItemMatchesObjectType,
      matchesObjectTypeForHardGate: memoryItemMatchesObjectTypeForHardGate,
      semanticSimilarityById: new Map([
        [songA.id, 0.72],
        [songB.id, 0.62]
      ])
    })
    expect(withHigh.outcome).toBe('top_pick')
    expect(withHigh.totalRankedCount).toBe(2)
    expect(withHigh.alsoPossible.map(m => m.item.id)).toContain(songB.id)

    const withLow = buildRecallResult('五月天的歌', groups, {
      contentTerms: ['五月天'],
      objectTypes: ['song'],
      typeAnchor: 'song',
      typeHardGateApplied: true,
      matchesObjectType: memoryItemMatchesObjectType,
      matchesObjectTypeForHardGate: memoryItemMatchesObjectTypeForHardGate,
      semanticSimilarityById: new Map([
        [songA.id, 0.72],
        [songB.id, 0.58]
      ])
    })
    expect(withLow.alsoPossible.map(m => m.item.id)).not.toContain(songB.id)
  })
})

describe('纠错十六 · 0.45三通道 / 单桥absent≥2 / 短语 / embed / X-06计数 / 偏好兜底', () => {
  const fillers = (offset: number, count: number) =>
    Array.from({ length: count }, (_, i) =>
      bookmark({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${(offset + i).toString(16).padStart(12, '0')}`,
        title: `filler ${offset + i}`,
        url: `https://example.com/f-${offset + i}`
      })
    )

  function runCorpusGate(
    nDoc: number,
    target: MemoryItem,
    contentTerms: string[],
    bridgeTerms: string[],
    opts?: { strongSemantic?: boolean; cosine?: number }
  ) {
    const corpus = [...fillers(0x1600, nDoc - 1), target]
    const dfPack = buildContentTermDocumentFrequency(corpus, contentTerms, bridgeTerms)
    const corroborationOpts = {
      bridgeTerms,
      termDocumentFrequency: dfPack.termDocumentFrequency,
      corpusDocumentCount: dfPack.corpusDocumentCount,
      ...(opts?.strongSemantic ? { strongSemanticItemIds: new Set([target.id]) } : {})
    }
    return {
      dfPack,
      corroborationOpts,
      strong: resolveStrongDeliveryGateOutcome(target, contentTerms, undefined, corroborationOpts),
      lowCos:
        opts?.cosine != null
          ? resolveLowCosCorroboratedDeliveryGateOutcome(
              target,
              contentTerms,
              opts.cosine,
              0.45,
              corroborationOpts
            )
          : null
    }
  }

  it('双桥低 cos：0.45 走 bridge 双标题通道', () => {
    const doc = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1600',
      title: 'Ant colony cooperation field notes',
      text: 'Body'
    })
    const contentTerms = ['蚂蚁', '群落', '分工']
    const bridgeTerms = ['ant', 'colony', 'cooperation']
    for (const nDoc of [63, 5000] as const) {
      const { lowCos } = runCorpusGate(nDoc, doc, contentTerms, bridgeTerms, { cosine: 0.42 })
      expect(lowCos?.pass).toBe(true)
      expect(lowCos?.gateOutcome).toBe('pass_low_cos_bridge_dual_title')
    }
  })

  it('三核单桥：nDoc=63 全员缺席单桥+强语义；nDoc=5000 双桥标题', () => {
    const doc63 = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1601',
      title: 'Ant field notes',
      text: 'Short'
    })
    const contentTermsSmall = ['蚂蚁', '群落']
    const bridgeTerms = ['ant', 'colony', 'cooperation']
    const small = runCorpusGate(63, doc63, contentTermsSmall, bridgeTerms, { strongSemantic: true })
    expect(small.strong.gateOutcome).toBe('pass_strong_bridge_all_absent_single')
    const contentTerms = ['蚂蚁', '群落', '分工']

    const doc5k = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1601b',
      title: 'Ant colony cooperation field notes',
      text: 'Short'
    })
    const large = runCorpusGate(5000, doc5k, contentTerms, bridgeTerms, { strongSemantic: true })
    expect(large.strong.gateOutcome).toBe('pass_strong_bridge_dual_compact')
  })

  it('XN-27 混合缺席：单桥标题 + 强语义 → drop_weak_bridge_absent_multi', () => {
    // 标题撞 1 个 bridge 以入佐证池；混合缺席（「计划」在库）不得靠单桥+强语义出强卡
    const wall = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1602',
      title: 'Wall sits plan tip',
      text: 'Office ergonomics'
    })
    const contentTerms = ['健身房', '力量训练', '计划']
    const bridgeTerms = ['gym', 'strength', 'training', 'plan']
    const planNoise = Array.from({ length: 3 }, (_, i) =>
      bookmark({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${(0x1610 + i).toString(16).padStart(12, '0')}`,
        title: `训练计划 ${i}`,
        url: `https://example.com/plan-${i}`
      })
    )
    const corpus = [...fillers(0x1620, 59), wall, ...planNoise]
    const dfPack = buildContentTermDocumentFrequency(corpus, contentTerms, bridgeTerms)
    const strong = resolveStrongDeliveryGateOutcome(wall, contentTerms, undefined, {
      bridgeTerms,
      termDocumentFrequency: dfPack.termDocumentFrequency,
      corpusDocumentCount: dfPack.corpusDocumentCount,
      strongSemanticItemIds: new Set([wall.id])
    })
    expect(strong.pass).toBe(false)
    expect(strong.gateOutcome).toBe('drop_weak_bridge_absent_multi')
  })

  it('summary 单桥：contentAbsent≥2 时单 bridge 在 summary 不构成严格标题侧门', () => {
    const item = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1603',
      title: 'Neutral page title',
      text: 'Body without bridge tokens in title class strict set.'
    })
    item.clues.summary = 'office ergonomics plan sketch'
    const contentTerms = ['健身房', '力量训练', '计划']
    const bridgeTerms = ['plan']
    const planNoise = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1631',
      title: '训练计划模板',
      url: 'https://example.com/plan-template'
    })
    const dfPack = buildContentTermDocumentFrequency(
      [...fillers(0x1630, 60), item, planNoise],
      contentTerms,
      bridgeTerms
    )
    const strong = resolveStrongDeliveryGateOutcome(item, contentTerms, undefined, {
      bridgeTerms,
      termDocumentFrequency: dfPack.termDocumentFrequency,
      corpusDocumentCount: dfPack.corpusDocumentCount,
      strongSemanticItemIds: new Set([item.id])
    })
    expect(strong.pass).toBe(false)
    expect(strong.gateOutcome).toBe('drop_weak_bridge_absent_multi')
  })

  it('长摘录隔词短语过；单词偶撞拦', () => {
    const spaced = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1604',
      title: 'Travel diary',
      text: [
        'Packing lists, weather apps, tickets, laundry, hobbies and transit schedules. ',
        'The team discussed 南极 科考站 logistics during a long unrelated weekend diary entry. ',
        'More filler about groceries, museums, podcasts, transit, laundry, schedules and chores only.'
      ].join('')
    })
    const terms = ['南极', '科考站']
    const spacedDf = buildContentTermDocumentFrequency([...fillers(0x1640, 67), spaced], terms, [])
    const spacedOpts = {
      termDocumentFrequency: spacedDf.termDocumentFrequency,
      corpusDocumentCount: spacedDf.corpusDocumentCount
    }
    expect(longBodyExactMultiContentPhraseHit(spaced, terms, spacedOpts)).toBe(true)

    const single = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1605',
      title: 'Notes',
      text: `${'x'.repeat(200)} 南极 ${'y'.repeat(200)}`
    })
    expect(longBodyExactMultiContentPhraseHit(single, ['南极'], spacedOpts)).toBe(false)
  })

  it('混脚本 CJK 补桥；漫威媒体单主题只补 1 拉丁；两锚 cap=2', () => {
    expect(
      buildClueEmbeddingText({
        rawClue: '漫威英雄电影',
        parsed: {
          raw: '漫威英雄电影',
          contentTerms: ['漫威', '英雄'],
          bridgeTerms: ['marvel', 'heroes', 'avengers'],
          objectTypes: ['video'],
          confidence: 'high'
        } as import('@/core/recall/parse-recall-clue-types').ParsedRecallClue
      })
    ).toBe('漫威 英雄 marvel movie')

    expect(
      buildClueEmbeddingText({
        rawClue: '南极科考站生活',
        parsed: {
          raw: '南极科考站生活',
          contentTerms: ['南极', '科考'],
          bridgeTerms: ['antarctica', 'station', 'life', 'polar'],
          confidence: 'high'
        } as import('@/core/recall/parse-recall-clue-types').ParsedRecallClue
      })
    ).toBe('南极 科考 antarctica station')
  })

  it('偏好闭集兜底 most_frequent；具名站点活动不推断', () => {
    expect(inferPreferenceOperatorFromClue('我最常看的网站是哪个')?.preferenceOperator).toBe(
      'most_frequent'
    )
    expect(inferPreferenceOperatorFromClue('我最常去 github 干什么')).toBeNull()
    const parsed = mapLlmProposalToParsedClue(
      '我最常看的网站是哪个',
      {
        intent: 'question',
        contentTerms: [],
        timeLabel: null,
        objectTypes: null,
        assistantReply: '…'
      },
      Date.now()
    )
    expect(parsed.preferenceOperator).toBe('most_frequent')
    expect(parsed.intent ?? 'recall').toBe('recall')
  })

  it('世界知识问句：打捞不污染改判', () => {
    const parsed = mapLlmProposalToParsedClue(
      '谁写了红楼梦',
      {
        intent: 'question',
        contentTerms: [],
        timeLabel: null,
        objectTypes: null,
        assistantReply: '曹雪芹。',
        confidence: 'high'
      },
      Date.now()
    )
    expect(parsed.intent).toBe('question')
    expect(parsed.assistantReply).toContain('曹雪芹')
  })
})

describe('纠错十七 · 长正文区分核 / bridge 缺席覆盖 / gateOutcome', () => {
  const fillers = (offset: number, count: number) =>
    Array.from({ length: count }, (_, i) =>
      bookmark({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${(offset + i).toString(16).padStart(12, '0')}`,
        title: `filler ${offset + i}`,
        url: `https://example.com/f17-${offset + i}`
      })
    )

  /** 通用伴随词 df≈1–3：写入少量噪声书签，禁手工 dfMap */
  function companionNoise(offset: number, terms: string[], eachDf: number) {
    const out: MemoryItem[] = []
    let i = 0
    for (const term of terms) {
      for (let d = 0; d < eachDf; d += 1) {
        out.push(
          bookmark({
            id: `aaaaaaaa-aaaa-4aaa-8aaa-${(offset + i).toString(16).padStart(12, '0')}`,
            title: `noise ${term} ${d}`,
            url: `https://example.com/noise-${offset + i}`
          })
        )
        i += 1
      }
    }
    return out
  }

  function runDualNDoc(
    target: MemoryItem,
    contentTerms: string[],
    bridgeTerms: string[],
    extraCorpus: MemoryItem[] = [],
    opts?: { strongSemantic?: boolean; cosine?: number }
  ) {
    const out: Array<{
      nDoc: number
      strong: ReturnType<typeof resolveStrongDeliveryGateOutcome>
      lowCos: ReturnType<typeof resolveLowCosCorroboratedDeliveryGateOutcome> | null
      dfPack: ReturnType<typeof buildContentTermDocumentFrequency>
    }> = []
    for (const nDoc of [68, 5000] as const) {
      const extras = extraCorpus
      const fillerCount = Math.max(0, nDoc - 1 - extras.length)
      const corpus = [...fillers(0x1700 + nDoc, fillerCount), ...extras, target]
      expect(corpus.length).toBe(nDoc)
      const dfPack = buildContentTermDocumentFrequency(corpus, contentTerms, bridgeTerms)
      const corroborationOpts = {
        bridgeTerms,
        termDocumentFrequency: dfPack.termDocumentFrequency,
        corpusDocumentCount: dfPack.corpusDocumentCount,
        ...(opts?.strongSemantic ? { strongSemanticItemIds: new Set([target.id]) } : {})
      }
      out.push({
        nDoc,
        dfPack,
        strong: resolveStrongDeliveryGateOutcome(
          target,
          contentTerms,
          undefined,
          corroborationOpts
        ),
        lowCos:
          opts?.cosine != null
            ? resolveLowCosCorroboratedDeliveryGateOutcome(
                target,
                contentTerms,
                opts.cosine,
                0.45,
                corroborationOpts
              )
            : null
      })
    }
    return out
  }

  it('NEG-07 长正文：通用词共现窗 · cos 0.3988 与 0.50 均拦', () => {
    const weak = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1701',
      title: '记忆模型文本报道摘要',
      text: [
        'A long diary about packing lists, weather apps, museum tickets, and weekend plans. ',
        'Someone mentioned 预测模型 in a footnote while describing architecture notes. ',
        'The rest of the page is about grocery shopping, laundry, hobbies and transit only. ',
        'x'.repeat(80)
      ].join('')
    })
    const contentTerms = ['冰岛', '火山', '喷发', '预测', '模型']
    const companions = companionNoise(0x1710, ['预测', '模型'], 2)
    for (const cosine of [0.3988, 0.5] as const) {
      for (const row of runDualNDoc(weak, contentTerms, [], companions, { cosine })) {
        expect(row.strong.pass, `nDoc=${row.nDoc} strong`).toBe(false)
        expect(
          longBodyExactMultiContentPhraseHit(weak, contentTerms, {
            termDocumentFrequency: row.dfPack.termDocumentFrequency,
            corpusDocumentCount: row.dfPack.corpusDocumentCount
          })
        ).toBe(false)
        // cos≥0.45 不进低 cos 豁免；拦截靠强门。cos&lt;0.45 须低 cos 通道也拦
        if (cosine < 0.45) {
          expect(row.lowCos?.pass, `nDoc=${row.nDoc} cos=${cosine}`).toBe(false)
          expect(row.lowCos?.gateOutcome).toBe('drop_low_cos_no_channel')
        } else {
          expect(row.lowCos?.pass, `nDoc=${row.nDoc} cos=${cosine} 高于地板`).toBe(true)
        }
      }
    }
  })

  it('NEG-07 双桥形态：标题仅双伴随 bridge · cos 0.3988 与 0.50 均拦', () => {
    const weak = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1702',
      title: 'prediction model overview notes',
      text: 'Short body without cores.'
    })
    const contentTerms = ['冰岛', '火山', '喷发', '预测', '模型']
    const bridgeTerms = ['iceland', 'volcano', 'eruption', 'prediction', 'model']
    const companions = companionNoise(0x1720, ['prediction', 'model', '预测', '模型'], 2)
    for (const cosine of [0.3988, 0.5] as const) {
      for (const row of runDualNDoc(weak, contentTerms, bridgeTerms, companions, {
        cosine,
        strongSemantic: true
      })) {
        expect(row.strong.pass, `nDoc=${row.nDoc}`).toBe(false)
        if (cosine < 0.45) {
          expect(row.lowCos?.pass, `nDoc=${row.nDoc} cos=${cosine}`).toBe(false)
          expect(row.lowCos?.gateOutcome).toBe('drop_low_cos_no_channel')
        } else {
          expect(row.lowCos?.pass, `nDoc=${row.nDoc} cos=${cosine} 高于地板`).toBe(true)
        }
      }
    }
  })

  it('异域换库负例：他域长正文通用词不旁路', () => {
    const foreign = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1703',
      title: 'Urban planning weekly',
      text: [
        'City zoning notes and transit schedules fill this long diary entry about weekends. ',
        'Someone mentioned 模型 and 预测 while summarizing an unrelated architecture memo. ',
        'Groceries, laundry, podcasts, museums and hobbies occupy the remaining paragraphs. ',
        'y'.repeat(80)
      ].join('')
    })
    const contentTerms = ['南极', '科考站', '企鹅', '模型', '预测']
    const companions = companionNoise(0x1730, ['模型', '预测'], 2)
    for (const row of runDualNDoc(foreign, contentTerms, [], companions)) {
      expect(row.strong.pass).toBe(false)
      expect(row.strong.gateOutcome).not.toBe('pass_strong_long_body_phrase')
    }
  })

  it('正例：南极科考站长正文 · pass_strong_long_body_phrase', () => {
    const hit = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1704',
      title: 'Travel diary',
      text: [
        'Packing lists, weather apps, tickets, laundry, hobbies and transit schedules. ',
        'The team discussed 南极科考站 logistics during a long unrelated weekend diary entry. ',
        'More filler about groceries, museums, podcasts, transit, laundry, schedules and chores. ',
        'z'.repeat(40)
      ].join('')
    })
    const contentTerms = ['南极', '科考站']
    for (const row of runDualNDoc(hit, contentTerms, [])) {
      expect(row.strong.pass).toBe(true)
      expect(row.strong.gateOutcome).toBe('pass_strong_long_body_phrase')
    }
  })

  it('正例：蚂蚁双桥 absent 0 与 1 放行', () => {
    const ant = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1705',
      title: 'Ant colony cooperation field notes',
      text: 'Short'
    })
    // absent 0：content 全在库（目标自身）
    const contentPresent = ['ant', 'colony', 'cooperation']
    for (const row of runDualNDoc(ant, contentPresent, ['ant', 'colony', 'cooperation'])) {
      expect(row.dfPack.termDocumentFrequency.get('ant') ?? 0).toBeGreaterThan(0)
      expect(row.strong.pass).toBe(true)
    }
    // absent 1：一个 CJK 核缺席，双桥标题仍过
    const contentOneAbsent = ['蚂蚁', 'colony', 'cooperation']
    for (const row of runDualNDoc(ant, contentOneAbsent, ['ant', 'colony', 'cooperation'])) {
      expect(row.strong.pass).toBe(true)
      expect([
        'pass_strong_bridge_dual_compact',
        'pass_strong_content_compact',
        'pass_strong_content_title_coverage'
      ]).toContain(row.strong.gateOutcome)
    }
  })

  it('正例：APA 混脚本标题放行', () => {
    const apa = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1706',
      title: 'APA Formatting and Style Guide',
      url: 'https://owl.purdue.edu/owl/apa'
    })
    const contentTerms = ['apa', 'style', '引用格式']
    for (const row of runDualNDoc(apa, contentTerms, [])) {
      expect(row.strong.pass).toBe(true)
    }
  })

  it('正例：单核标题放行', () => {
    const hit = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1707',
      title: 'Linear Algebra Crash Course',
      url: 'https://www.youtube.com/watch?v=r17-single'
    })
    for (const row of runDualNDoc(hit, ['algebra'], [])) {
      expect(row.strong.pass).toBe(true)
      expect(row.strong.gateOutcome).toBe('pass_strong_content_compact')
    }
  })

  it('长正文空核（全员 df=0）返回 false', () => {
    const body = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1708',
      title: 'Unrelated',
      text: `${'pad '.repeat(80)}完全不相关的长正文`
    })
    const contentTerms = ['冰岛', '火山', '喷发']
    for (const nDoc of [68, 5000] as const) {
      const corpus = [...fillers(0x1740 + nDoc, nDoc - 1), body]
      const dfPack = buildContentTermDocumentFrequency(corpus, contentTerms, [])
      expect([...dfPack.termDocumentFrequency.values()].every(df => df === 0)).toBe(true)
      expect(
        longBodyExactMultiContentPhraseHit(body, contentTerms, {
          termDocumentFrequency: dfPack.termDocumentFrequency,
          corpusDocumentCount: dfPack.corpusDocumentCount
        })
      ).toBe(false)
    }
  })
})

describe('纠错十八 · 纯跨语言不抬 minBridgeHits / 混合缺席维持', () => {
  const fillers = (offset: number, count: number) =>
    Array.from({ length: count }, (_, i) =>
      bookmark({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${(offset + i).toString(16).padStart(12, '0')}`,
        title: `filler ${offset + i}`,
        url: `https://example.com/f18-${offset + i}`
      })
    )

  function companionNoise(offset: number, terms: string[], eachDf: number) {
    const out: MemoryItem[] = []
    let i = 0
    for (const term of terms) {
      for (let d = 0; d < eachDf; d += 1) {
        out.push(
          bookmark({
            id: `aaaaaaaa-aaaa-4aaa-8aaa-${(offset + i).toString(16).padStart(12, '0')}`,
            title: `noise ${term} ${d}`,
            url: `https://example.com/noise18-${offset + i}`
          })
        )
        i += 1
      }
    }
    return out
  }

  function runDualNDoc(
    target: MemoryItem,
    contentTerms: string[],
    bridgeTerms: string[],
    extraCorpus: MemoryItem[] = [],
    opts?: { strongSemantic?: boolean; cosine?: number }
  ) {
    const out: Array<{
      nDoc: number
      strong: ReturnType<typeof resolveStrongDeliveryGateOutcome>
      lowCos: ReturnType<typeof resolveLowCosCorroboratedDeliveryGateOutcome> | null
      dfPack: ReturnType<typeof buildContentTermDocumentFrequency>
      minBridgeHits: number
      allContentAbsent: boolean
    }> = []
    for (const nDoc of [68, 5000] as const) {
      const extras = extraCorpus
      const fillerCount = Math.max(0, nDoc - 1 - extras.length)
      const corpus = [...fillers(0x1800 + nDoc, fillerCount), ...extras, target]
      expect(corpus.length).toBe(nDoc)
      const dfPack = buildContentTermDocumentFrequency(corpus, contentTerms, bridgeTerms)
      const allContentAbsent = allDistinctiveContentTermsAbsentInCorpus(contentTerms, {
        termDocumentFrequency: dfPack.termDocumentFrequency,
        corpusDocumentCount: dfPack.corpusDocumentCount
      })
      const contentMeta = computeDistinctiveContentMeta(contentTerms, {
        termDocumentFrequency: dfPack.termDocumentFrequency,
        corpusDocumentCount: dfPack.corpusDocumentCount
      })
      const corroborationOpts = {
        bridgeTerms,
        termDocumentFrequency: dfPack.termDocumentFrequency,
        corpusDocumentCount: dfPack.corpusDocumentCount,
        ...(opts?.strongSemantic ? { strongSemanticItemIds: new Set([target.id]) } : {})
      }
      out.push({
        nDoc,
        dfPack,
        allContentAbsent,
        minBridgeHits: minDistinctiveBridgeCompactHitsForStrongDelivery(bridgeTerms, {
          termDocumentFrequency: dfPack.termDocumentFrequency,
          corpusDocumentCount: dfPack.corpusDocumentCount,
          contentAbsentDistinctiveCount: contentMeta.absentDistinctiveCount,
          allContentDistinctiveAbsent: allContentAbsent
        }),
        strong: resolveStrongDeliveryGateOutcome(
          target,
          contentTerms,
          undefined,
          corroborationOpts
        ),
        lowCos:
          opts?.cosine != null
            ? resolveLowCosCorroboratedDeliveryGateOutcome(
                target,
                contentTerms,
                opts.cosine,
                0.45,
                corroborationOpts
              )
            : null
      })
    }
    return out
  }

  it('蚂蚁全缺席 + bridge absent_b≥2：双桥放行 · gateOutcome 精确', () => {
    // 真机蚂蚁动画：content 纯跨语言全缺席；bridge 含跑偏 df=0 词；标题仅双核
    // 旧抬门槛 max(2,ceil,absent+1)≥3 会误杀；纠错十八维持 minBridgeHits=2
    const ant = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1801',
      title: 'Ant colony field notes',
      text: 'Short body'
    })
    const contentTerms = ['蚂蚁', '群落', '分工']
    const bridgeTerms = ['ant', 'colony', 'cooperation', 'manifold', 'topology']
    for (const row of runDualNDoc(ant, contentTerms, bridgeTerms)) {
      expect(row.allContentAbsent, `nDoc=${row.nDoc}`).toBe(true)
      expect(row.dfPack.termDocumentFrequency.get('蚂蚁') ?? 0).toBe(0)
      expect(row.dfPack.termDocumentFrequency.get('cooperation') ?? 0).toBe(0)
      expect(row.dfPack.termDocumentFrequency.get('manifold') ?? 0).toBe(0)
      expect(row.dfPack.termDocumentFrequency.get('topology') ?? 0).toBe(0)
      expect(row.dfPack.termDocumentFrequency.get('ant') ?? 0).toBeGreaterThan(0)
      const bridgeMeta = computeDistinctiveContentMeta(bridgeTerms, {
        termDocumentFrequency: row.dfPack.termDocumentFrequency,
        corpusDocumentCount: row.dfPack.corpusDocumentCount
      })
      expect(bridgeMeta.absentDistinctiveCount).toBeGreaterThanOrEqual(2)
      expect(bridgeMeta.distinctiveTotalCount).toBeGreaterThanOrEqual(3)
      // 旧公式会抬到 ≥3；双桥标题不够 → 误杀
      const raisedIfMixed = Math.max(
        2,
        Math.ceil(bridgeMeta.distinctiveTotalCount / 2),
        bridgeMeta.absentDistinctiveCount + 1
      )
      expect(raisedIfMixed).toBeGreaterThan(2)
      expect(row.minBridgeHits).toBe(2)
      expect(row.strong.pass, `nDoc=${row.nDoc}`).toBe(true)
      expect(row.strong.gateOutcome).toBe('pass_strong_bridge_dual_compact')
    }
  })

  it('NEG-07 混合缺席双桥：标题仅伴随 · cos 0.3988 与 0.50 仍拦', () => {
    const weak = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1802',
      title: 'prediction model overview notes',
      text: 'Short body without cores.'
    })
    const contentTerms = ['冰岛', '火山', '喷发', '预测', '模型']
    const bridgeTerms = ['iceland', 'volcano', 'eruption', 'prediction', 'model']
    const companions = companionNoise(0x1820, ['prediction', 'model', '预测', '模型'], 2)
    for (const cosine of [0.3988, 0.5] as const) {
      for (const row of runDualNDoc(weak, contentTerms, bridgeTerms, companions, {
        cosine,
        strongSemantic: true
      })) {
        expect(row.allContentAbsent, `nDoc=${row.nDoc}`).toBe(false)
        expect(row.minBridgeHits).toBeGreaterThan(2)
        expect(row.strong.pass, `nDoc=${row.nDoc}`).toBe(false)
        expect(row.strong.gateOutcome).toBe('drop_weak_bridge_absent_multi')
        if (cosine < 0.45) {
          expect(row.lowCos?.pass, `nDoc=${row.nDoc} cos=${cosine}`).toBe(false)
          expect(row.lowCos?.gateOutcome).toBe('drop_low_cos_no_channel')
        } else {
          expect(row.lowCos?.pass, `nDoc=${row.nDoc} cos=${cosine} 高于地板`).toBe(true)
        }
      }
    }
  })

  it('NEG-07 混合缺席长正文：通用词共现窗 · cos 0.3988 与 0.50 仍拦', () => {
    const weak = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1803',
      title: '记忆模型文本报道摘要',
      text: [
        'A long diary about packing lists, weather apps, museum tickets, and weekend plans. ',
        'Someone mentioned 预测模型 in a footnote while describing architecture notes. ',
        'The rest of the page is about grocery shopping, laundry, hobbies and transit only. ',
        'x'.repeat(80)
      ].join('')
    })
    const contentTerms = ['冰岛', '火山', '喷发', '预测', '模型']
    const companions = companionNoise(0x1830, ['预测', '模型'], 2)
    for (const cosine of [0.3988, 0.5] as const) {
      for (const row of runDualNDoc(weak, contentTerms, [], companions, { cosine })) {
        expect(row.allContentAbsent, `nDoc=${row.nDoc}`).toBe(false)
        expect(row.strong.pass, `nDoc=${row.nDoc} strong`).toBe(false)
        expect(
          longBodyExactMultiContentPhraseHit(weak, contentTerms, {
            termDocumentFrequency: row.dfPack.termDocumentFrequency,
            corpusDocumentCount: row.dfPack.corpusDocumentCount
          })
        ).toBe(false)
        if (cosine < 0.45) {
          expect(row.lowCos?.pass, `nDoc=${row.nDoc} cos=${cosine}`).toBe(false)
          expect(row.lowCos?.gateOutcome).toBe('drop_low_cos_no_channel')
        } else {
          expect(row.lowCos?.pass, `nDoc=${row.nDoc} cos=${cosine} 高于地板`).toBe(true)
        }
      }
    }
  })

  it('异域换库对偶：混合缺席拦 / 全缺席跨语言放行', () => {
    const contentMixed = ['南极', '科考站', '企鹅', '模型', '预测']
    const companions = companionNoise(0x1840, ['模型', '预测'], 2)

    const mixedHit = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1804',
      title: 'prediction model weekly digest',
      text: 'Short body without polar cores.'
    })
    const bridgeMixed = ['antarctica', 'station', 'penguin', 'prediction', 'model']
    for (const row of runDualNDoc(mixedHit, contentMixed, bridgeMixed, companions, {
      strongSemantic: true
    })) {
      expect(row.allContentAbsent, `nDoc=${row.nDoc} mixed`).toBe(false)
      expect(row.minBridgeHits).toBeGreaterThan(2)
      expect(row.strong.pass).toBe(false)
      expect(row.strong.gateOutcome).toBe('drop_weak_bridge_absent_multi')
    }

    // 标题仅双桥：在旧抬门槛下不够；全缺席跨语言仍放行
    const pureHit = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1805',
      title: 'Antarctica station field log',
      text: 'Short'
    })
    const contentPure = ['南极', '科考站', '企鹅']
    const bridgePure = ['antarctica', 'station', 'penguin', 'manifold', 'topology']
    for (const row of runDualNDoc(pureHit, contentPure, bridgePure, [], {
      strongSemantic: true
    })) {
      expect(row.allContentAbsent, `nDoc=${row.nDoc} pure`).toBe(true)
      expect(row.dfPack.termDocumentFrequency.get('penguin') ?? 0).toBe(0)
      expect(row.dfPack.termDocumentFrequency.get('manifold') ?? 0).toBe(0)
      expect(row.minBridgeHits).toBe(2)
      expect(row.strong.pass).toBe(true)
      expect(row.strong.gateOutcome).toBe('pass_strong_bridge_dual_compact')
    }
  })
})

describe('纠错十九 · S1–S5 双规模 df 真算异域对偶', () => {
  const fillers = (offset: number, count: number) =>
    Array.from({ length: count }, (_, i) =>
      bookmark({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${(offset + i).toString(16).padStart(12, '0')}`,
        title: `corpus filler ${offset + i}`,
        url: `https://example.com/fill-${offset + i}`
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
    const corpus = [...fillers(0x1900, Math.max(0, nDoc - 1 - extras.length)), ...extras, target]
    const dfPack = buildContentTermDocumentFrequency(corpus, contentTerms, bridgeTerms)
    const corroborationOpts = {
      bridgeTerms,
      termDocumentFrequency: dfPack.termDocumentFrequency,
      corpusDocumentCount: dfPack.corpusDocumentCount,
      ...(opts?.strongSemantic ? { strongSemanticItemIds: new Set([target.id]) } : {})
    }
    return {
      dfPack,
      strong: resolveStrongDeliveryGateOutcome(target, contentTerms, undefined, corroborationOpts),
      allAbsent: allDistinctiveContentTermsAbsentInCorpus(contentTerms, {
        termDocumentFrequency: dfPack.termDocumentFrequency,
        corpusDocumentCount: dfPack.corpusDocumentCount
      }),
      meta: computeDistinctiveContentMeta(contentTerms, {
        termDocumentFrequency: dfPack.termDocumentFrequency,
        corpusDocumentCount: dfPack.corpusDocumentCount
      })
    }
  }

  it('S1 三核单桥正例：全缺席稀缺桥 + 强语义；泛词单桥 / 混合缺席负例', () => {
    // 标题仅单桥 ant（勿写 colony，否则走 dual_compact）
    const ant = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1901',
      title: 'Ant field notes',
      text: 'Short'
    })
    const contentTerms = ['蚂蚁', '群落', '分工']
    const bridgeTerms = ['ant', 'colony', 'cooperation']
    for (const nDoc of [68, 5000] as const) {
      const row = runDual(nDoc, ant, contentTerms, bridgeTerms, [], { strongSemantic: true })
      expect(row.allAbsent, `nDoc=${nDoc}`).toBe(true)
      expect(row.meta.absentDistinctiveCount).toBeGreaterThanOrEqual(2)
      expect(row.dfPack.termDocumentFrequency.get('ant') ?? 0).toBeGreaterThan(0)
      const df = row.dfPack.termDocumentFrequency.get('ant') ?? 0
      expect(df / nDoc).toBeLessThanOrEqual(0.1)
      expect(row.strong.pass, `nDoc=${nDoc}`).toBe(true)
      expect(row.strong.gateOutcome).toBe('pass_strong_bridge_all_absent_single')
    }

    // 泛词单桥：bridge 高 df（>0.10）→ 稀缺门关
    const generic = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1902',
      title: 'Plan overview notes',
      text: 'Short'
    })
    for (const nDoc of [68, 5000] as const) {
      const planNoiseCount = Math.max(12, Math.ceil(nDoc * 0.15))
      const planNoise = Array.from({ length: planNoiseCount }, (_, i) =>
        bookmark({
          id: `cccccccc-cccc-4ccc-8ccc-${i.toString(16).padStart(12, '0')}`,
          title: `Weekly plan ${i}`,
          url: `https://example.com/plan-${nDoc}-${i}`
        })
      )
      const row = runDual(nDoc, generic, ['蚂蚁', '群落', '分工'], ['plan'], planNoise, {
        strongSemantic: true
      })
      const planDf = row.dfPack.termDocumentFrequency.get('plan') ?? 0
      expect(planDf / nDoc).toBeGreaterThan(0.1)
      expect(row.allAbsent).toBe(true)
      expect(row.strong.pass, `nDoc=${nDoc} generic`).toBe(false)
    }

    // 混合缺席负例
    const wall = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1903',
      title: 'Wall sits tip',
      text: 'Office'
    })
    const mixNoise = Array.from({ length: 3 }, (_, i) =>
      bookmark({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${(0x1930 + i).toString(16).padStart(12, '0')}`,
        title: `训练计划 ${i}`,
        url: `https://example.com/xp-${i}`
      })
    )
    for (const nDoc of [68, 5000] as const) {
      const row = runDual(
        nDoc,
        wall,
        ['健身房', '力量训练', '计划'],
        ['gym', 'strength'],
        mixNoise,
        { strongSemantic: true }
      )
      expect(row.allAbsent).toBe(false)
      expect(row.strong.pass).toBe(false)
      expect(['drop_weak_bridge_absent_multi', 'drop_not_corroborated']).toContain(
        row.strong.gateOutcome
      )
    }
  })

  it('S2 webrtc 正例 / web 负例：零缺席高稀缺桶不抬门', () => {
    // 同槽 webrtc（稀缺）+ web（高 df）：稀缺零缺席桶 required=1；正例标题命中稀缺核，负例只撞高 df 同胞
    const mixedTerms = ['webrtc', 'web', '实时']
    for (const nDoc of [68, 5000] as const) {
      const webNoiseCount = Math.max(12, Math.ceil(nDoc * 0.15))
      const webNoise = Array.from({ length: webNoiseCount }, (_, i) =>
        bookmark({
          id: `bbbbbbbb-bbbb-4bbb-8bbb-${i.toString(16).padStart(12, '0')}`,
          title: `Web portal tips ${i}`,
          url: `https://example.com/web-${nDoc}-${i}`
        })
      )
      // 负例语料也须含 webrtc，否则稀缺核 df=0、零缺席桶不成立
      const webrtcNoise = bookmark({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa193f',
        title: 'WebRTC protocol overview',
        url: 'https://webrtc.example.com/overview'
      })
      const webrtcDoc = bookmark({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1940',
        title: 'WebRTC realtime media guide',
        url: 'https://webrtc.example.com/guide'
      })
      const positive = runDual(nDoc, webrtcDoc, mixedTerms, [], [...webNoise, webrtcNoise])
      expect(
        minDistinctiveCompactHitsForStrongDelivery(
          positive.meta.distinctiveTotalCount,
          positive.meta.absentDistinctiveCount,
          positive.dfPack.corpusDocumentCount,
          1,
          {
            contentTerms: mixedTerms,
            termDocumentFrequency: positive.dfPack.termDocumentFrequency
          }
        )
      ).toBe(1)
      expect(positive.strong.pass, `nDoc=${nDoc} webrtc`).toBe(true)

      const webDoc = bookmark({
        id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1941',
        title: 'Web portal tips home',
        url: 'https://example.com/web-home'
      })
      const negative = runDual(nDoc, webDoc, mixedTerms, [], [...webNoise, webrtcNoise])
      const webDf = negative.dfPack.termDocumentFrequency.get('web') ?? 0
      expect(webDf / nDoc).toBeGreaterThan(0.1)
      expect(negative.dfPack.termDocumentFrequency.get('webrtc') ?? 0).toBeGreaterThan(0)
      expect(negative.strong.pass, `nDoc=${nDoc} web`).toBe(false)
    }
  })

  it('S4 summary 凑桥负例；|D|=2 absent=1 须稀缺标题', () => {
    const item = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1960',
      title: 'Neutral page title',
      text: 'Body without bridge in title.'
    })
    item.clues.summary = 'office ergonomics plan sketch'
    for (const nDoc of [68, 5000] as const) {
      const row = runDual(
        nDoc,
        item,
        ['健身房', '力量训练'],
        ['plan'],
        [
          bookmark({
            id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa1961',
            title: '训练计划模板',
            url: 'https://example.com/plan-t'
          })
        ],
        { strongSemantic: true }
      )
      expect(row.meta.absentDistinctiveCount).toBeGreaterThanOrEqual(1)
      expect(row.strong.pass).toBe(false)
    }
  })
})

describe('纠错二十 · content 子门失败 fallthrough → bridge / 长正文', () => {
  const fillers = (offset: number, count: number) =>
    Array.from({ length: count }, (_, i) =>
      bookmark({
        id: `aaaaaaaa-aaaa-4aaa-8aaa-${(offset + i).toString(16).padStart(12, '0')}`,
        title: `corpus filler ${offset + i}`,
        url: `https://example.com/f20-${offset + i}`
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
    const corpus = [...fillers(0x2000, Math.max(0, nDoc - 1 - extras.length)), ...extras, target]
    expect(corpus.length).toBe(nDoc)
    const dfPack = buildContentTermDocumentFrequency(corpus, contentTerms, bridgeTerms)
    const corroborationOpts = {
      bridgeTerms,
      termDocumentFrequency: dfPack.termDocumentFrequency,
      corpusDocumentCount: dfPack.corpusDocumentCount,
      ...(opts?.strongSemantic ? { strongSemanticItemIds: new Set([target.id]) } : {})
    }
    return {
      dfPack,
      strong: resolveStrongDeliveryGateOutcome(target, contentTerms, undefined, corroborationOpts),
      meta: computeDistinctiveContentMeta(contentTerms, {
        termDocumentFrequency: dfPack.termDocumentFrequency,
        corpusDocumentCount: dfPack.corpusDocumentCount
      })
    }
  }

  it('① domain 命中 + 2–3 标题 bridge → pass_strong_bridge_dual_compact', () => {
    // content 仅 domain 标签命中（非标题类）→ 子门失败；双桥标题 fallthrough 放行
    const target = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2001',
      title: 'Ant colony field notes',
      url: 'https://slack.com/help/articles/colony-notes'
    })
    const contentTerms = ['slack', '蚂蚁', '群落']
    const bridgeTerms = ['ant', 'colony', 'cooperation']
    for (const nDoc of [68, 5000] as const) {
      const row = runDual(nDoc, target, contentTerms, bridgeTerms)
      expect(row.meta.absentDistinctiveCount, `nDoc=${nDoc}`).toBeGreaterThanOrEqual(1)
      expect(row.meta.distinctiveTotalCount).toBeGreaterThanOrEqual(3)
      expect(row.strong.pass, `nDoc=${nDoc}`).toBe(true)
      expect(row.strong.gateOutcome).toBe('pass_strong_bridge_dual_compact')
    }
  })

  it('② 短摘录≤160 content 命中 + 标题单桥 + 强语义 → pass_strong_bridge_single_semantic', () => {
    const target = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2002',
      title: 'Ant field notes',
      text: 'Short packing note about 蚂蚁 logistics only.'
    })
    expect(target.clues.textExcerpt!.length).toBeLessThanOrEqual(160)
    const contentTerms = ['蚂蚁', '群落', 'cooperation']
    const bridgeTerms = ['ant', 'colony', 'cooperation']
    const coopNoise = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2003',
      title: 'cooperation overview weekly',
      url: 'https://example.com/coop-noise'
    })
    for (const nDoc of [68, 5000] as const) {
      const row = runDual(nDoc, target, contentTerms, bridgeTerms, [coopNoise], {
        strongSemantic: true
      })
      expect(row.meta.absentDistinctiveCount, `nDoc=${nDoc}`).toBe(1)
      expect(row.meta.distinctiveTotalCount).toBeGreaterThanOrEqual(3)
      expect(row.strong.pass, `nDoc=${nDoc}`).toBe(true)
      expect(row.strong.gateOutcome).toBe('pass_strong_bridge_single_semantic')
    }
  })

  it('③ 品牌 host + 单标题桥 → dual_compact；附注凑桥仍 false', () => {
    // suppress + S 桶稀缺 host 对称：titleHits≥1 时 content 稀缺 host 可 +1 → dual_compact
    const domainHit = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2004',
      title: 'Ant field notes',
      url: 'https://slack.com/help/articles/ant-notes'
    })
    const contentTerms = ['slack', '蚂蚁', '群落']
    for (const nDoc of [68, 5000] as const) {
      const singleBridge = runDual(nDoc, domainHit, contentTerms, ['ant'])
      expect(singleBridge.strong.pass, `nDoc=${nDoc} brand-host`).toBe(true)
      expect(singleBridge.strong.gateOutcome).toBe('pass_strong_bridge_dual_compact')
    }

    // 附注凑桥：contentAbsent≥1 时 note 不计 bridge 强出口
    const noteOnly = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2005',
      title: 'Wall sits tip',
      text: 'Office chair notes.'
    })
    noteOnly.clues.note = 'ant colony cooperation sketch'
    for (const nDoc of [68, 5000] as const) {
      const row = runDual(
        nDoc,
        noteOnly,
        ['蚂蚁', '群落', '分工'],
        ['ant', 'colony', 'cooperation'],
        [],
        { strongSemantic: true }
      )
      expect(row.strong.pass, `nDoc=${nDoc} note`).toBe(false)
    }
  })
})

describe('1-102-4 · B03 媒体类型表面不降格内容词 + firm 媒体交付硬门前置', () => {
  const testUrl = (host: string, path: string) => ['https:', '', host, path].join('/')
  const lyriaTool = bookmark({
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2401',
    title: 'Lyria 歌曲产生器 — 音乐工具',
    url: testUrl('gemini.example.com', 'music'),
    tags: ['page'],
    summary: 'AI audio generation studio tool, not a song track'
  })
  const lyricsWriting = excerpt({
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2402',
    title: '歌词创作笔记',
    text: '讨论如何写歌词与编曲结构，music writing tips。',
    tags: ['writing']
  })
  const qqSong = bookmark({
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2403',
    title: '温柔 - 五月天',
    url: testUrl('y.qq.com', 'n/ryqq/songDetail/001024'),
    tags: ['song'],
    summary: '听歌曲目：温柔，五月天'
  })
  const spotifySong = bookmark({
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2404',
    title: 'Bohemian Rhapsody - Queen',
    url: testUrl('open.spotify.com', 'track/4u7EnebtmKWzUH433cf5Qv'),
    tags: ['song'],
    summary: '听歌曲目：Bohemian Rhapsody，Queen'
  })
  const vault = [lyriaTool, lyricsWriting, qqSong, spotifySong]

  it('B03 端到端（LLM grounding 形态）：music I listened to → 保留 firm song、剥离 music 与同类型 bridge，真歌出卡且 Lyria 零出现', () => {
    const parsed = mapLlmProposalToParsedClue(
      'music I listened to',
      {
        intent: 'recall',
        objectTypes: null,
        contentTerms: ['music'],
        bridgeTerms: ['歌曲', '音乐', '歌单'],
        timeLabel: null
      },
      NOW_MS
    )
    expect(parsed.objectTypes).toContain('song')
    expect(parsed.typeAnchor).toBe('song')
    expect(parsed.contentTerms).not.toContain('music')
    expect(parsed.contentTerms).toEqual([])
    expect(parsed.bridgeTerms ?? []).not.toEqual(expect.arrayContaining(['歌曲', '音乐']))

    const result = recallByKeywordWithParsedClue(vault, 'music I listened to', {
      nowMs: NOW_MS,
      parsed
    })
    const ids = rankedIds(result)
    expect(result.outcome).toBe('top_pick')
    expect(ids).toEqual(expect.arrayContaining([qqSong.id, spotifySong.id]))
    expect(ids).not.toContain(lyriaTool.id)
    expect(ids).not.toContain(lyricsWriting.id)
  })

  it('B03 规则路径同口径：parseRecallClue("music I listened to") → firm song 且无残余内容词', () => {
    const parsed = parseRecallClue('music I listened to', { nowMs: NOW_MS })
    expect(parsed.objectTypes).toContain('song')
    expect(parsed.typeAnchor).toBe('song')
    expect(parsed.contentTerms).toEqual([])

    const result = recallByKeywordWithParsedClue(vault, 'music I listened to', {
      nowMs: NOW_MS,
      parsed
    })
    const ids = rankedIds(result)
    expect(ids).toEqual(expect.arrayContaining([qqSong.id, spotifySong.id]))
    expect(ids).not.toContain(lyriaTool.id)
  })

  it('交付硬门前置：firm objectTypes=[song]（即使无 typeAnchor）在 keyword/bridge/语义出口均拦截无实证 Lyria', () => {
    // 模拟上游仅传 objectTypes=['song'] 且无 typeAnchor，Lyria 靠 URL music + 标题歌曲/音乐 + 高语义试图过门
    const directRes = buildRecallResult(
      'music I listened to',
      [
        {
          item: lyriaTool,
          score: RECALL_TOP_PICK_MIN_SCORE + 20,
          matchedFields: ['title', 'url']
        },
        {
          item: qqSong,
          score: RECALL_TOP_PICK_MIN_SCORE + 6,
          matchedFields: ['tags']
        }
      ],
      {
        objectTypes: ['song'],
        contentTerms: ['music'],
        bridgeTerms: ['歌曲', '音乐'],
        matchesObjectType: memoryItemMatchesObjectType,
        matchesObjectTypeForHardGate: memoryItemMatchesObjectTypeForHardGate,
        allowPureSemanticDelivery: true,
        semanticSimilarityById: new Map([
          [lyriaTool.id, 0.85],
          [qqSong.id, 0.65]
        ]),
        pureSemanticMinCosine: HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE
      }
    )
    expect(rankedIds(directRes)).not.toContain(lyriaTool.id)

    // recallByKeywordWithParsedClue 直接接收 LLM 形态 parsed（带 firm objectTypes=['song']，无 typeAnchor）
    const llmLikeParsed = {
      raw: 'music I listened to',
      objectTypes: ['song'] as const,
      contentTerms: ['music'],
      bridgeTerms: ['歌曲', '音乐'],
      confidence: 'medium' as const
    }
    const kwRes = recallByKeywordWithParsedClue(vault, 'music I listened to', {
      nowMs: NOW_MS,
      parsed: { ...llmLikeParsed, objectTypes: [...llmLikeParsed.objectTypes] }
    })
    expect(rankedIds(kwRes)).not.toContain(lyriaTool.id)
    expect(rankedIds(kwRes)).not.toContain(lyricsWriting.id)
  })

  it('回归锁：中文「前几天听过的歌」「我存的歌」正常出真歌且 Lyria 零出现', () => {
    for (const clue of ['前几天听过的歌', '我存的歌'] as const) {
      const parsed = mapLlmProposalToParsedClue(
        clue,
        {
          intent: 'recall',
          objectTypes: ['song'],
          contentTerms: [],
          timeLabel: clue === '前几天听过的歌' ? 'recent' : null
        },
        NOW_MS
      )
      expect(parsed.objectTypes).toContain('song')
      const res = recallByKeywordWithParsedClue(vault, clue, { nowMs: NOW_MS, parsed })
      const ids = rankedIds(res)
      expect(ids).toEqual(expect.arrayContaining([qqSong.id, spotifySong.id]))
      expect(ids).not.toContain(lyriaTool.id)
      expect(ids).not.toContain(lyricsWriting.id)
    }
  })

  it('回归锁：hedged「好像是首歌」维持软门，不回退为硬筛', () => {
    const noteItem = excerpt({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2405',
      title: '夜雨随记',
      text: '窗外下雨听见一段旋律，记下夜雨随记。'
    })
    const clue = '好像是首歌，讲夜雨随记'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    expect(parsed.objectTypes).toContain('song')
    expect(isObjectTypeHedged(parsed, 'song')).toBe(true)
    const res = recallByKeywordWithParsedClue([noteItem, qqSong], clue, {
      nowMs: NOW_MS,
      parsed
    })
    expect(rankedIds(res)).toContain(noteItem.id)
  })

  it('回归锁：exclude song 零泄漏（不误进正向 objectTypes 且交付零 song）', () => {
    const article = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaa2406',
      title: '五月天演唱会回顾文章',
      url: testUrl('example.com', 'mayday-essay'),
      tags: ['article']
    })
    const clue = '五月天，不要歌曲'
    const parsed = mapLlmProposalToParsedClue(
      clue,
      {
        intent: 'recall',
        objectTypes: ['song'],
        contentTerms: ['五月天', '歌曲']
      },
      NOW_MS
    )
    expect(parsed.excludeObjectTypes).toContain('song')
    expect(parsed.objectTypes ?? []).not.toContain('song')
    const res = recallByKeywordWithParsedClue([article, qqSong, lyriaTool], clue, {
      nowMs: NOW_MS,
      parsed
    })
    expect(rankedIds(res)).toContain(article.id)
    expect(rankedIds(res)).not.toContain(qqSong.id)
  })
})
