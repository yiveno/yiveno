/**
 * 批次 recall-correction-recall-ascend：
 * J1–J8 不变量 + C1/C3/A4/time + Ca–Cd / Aa–Ac 探针。
 */
import { describe, expect, it } from 'vitest'

import { testTranslateEn } from '@/core/i18n/test-translate-en'
import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import {
  applyRulesDialogCorrection,
  extractChineseCorrectionSlots
} from '@/core/recall/dialog-correction'
import { isConceptGrainContentTerm } from '@/core/recall/content-term-concept-grain'
import { buildRecallCardProof } from '@/core/recall/build-recall-card-proof'
import { buildRecallResult } from '@/core/recall/build-recall-result'
import { explainRecallMatch } from '@/core/recall/explain-recall-match'
import {
  ASCEND_RELATIVE_SEMANTIC_DELIVERY_LIMIT,
  ASCEND_RELATIVE_SEMANTIC_MIN_COSINE,
  HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE,
  HYBRID_STRONG_SEMANTIC_MIN_COSINE
} from '@/core/recall/hybrid-fusion'
import { mergeRecallDialogTurn } from '@/core/recall/merge-recall-dialog-turn'
import {
  memoryItemInTimeRange,
  memoryItemMatchesObjectType,
  memoryItemMatchesObjectTypeForHardGate,
  recallByKeywordWithParsedClue,
  recallMatchesByConstraintNeighborhood,
  shouldHardFilterByTime
} from '@/core/recall/orchestrate-keyword-recall'
import {
  parseRecallClue,
  resolveRecallTimeField,
  resolveRelativeTimeRange
} from '@/core/recall/parse-recall-clue'
import type { ParsedRecallClue } from '@/core/recall/parse-recall-clue-types'
import {
  applyBroadThemeBrowseNormalization,
  isBroadThemeBrowseClue
} from '@/core/recall/broad-theme-browse'
import {
  assessAscendWiden,
  applyDialogOperators,
  clueHasAscendWidenOperator
} from '@/core/recall/recall-dialog-operators'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'

const OWNER = '11111111-1111-4111-8111-111111111111'
const PROFILE = '22222222-2222-4222-8222-222222222222'
const NOW_MS = Date.parse('2026-12-31T15:30:00.000Z')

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

function rankedPool(result: RecallResult): RecallMatch[] {
  return [...(result.topPick ? [result.topPick] : []), ...result.alsoPossible]
}

function mergeTurn(
  accumulated: ParsedRecallClue | null,
  utterance: string,
  priorUtterances: string[] = [],
  priorConditions?: ReturnType<typeof mergeRecallDialogTurn>['conditions']
): ReturnType<typeof mergeRecallDialogTurn> {
  const currentParsed = applyRulesDialogCorrection(
    utterance,
    parseRecallClue(utterance, { nowMs: NOW_MS }),
    accumulated
  )
  return mergeRecallDialogTurn({
    accumulated,
    currentParsed,
    priorUserUtterances: priorUtterances,
    currentUtterance: utterance,
    ...(priorConditions ? { priorConditions } : {}),
    nowMs: NOW_MS
  })
}

describe('recall-correction-recall-ascend · C1 纠正 peel（J1–J3）', () => {
  const positives: Array<{ clue: string; expectContent: string[]; expectTypes: string[] }> = [
    { clue: '不是 Zoom，是流星雨那篇', expectContent: ['流星雨'], expectTypes: [] },
    { clue: '不是爵士是民谣那首', expectContent: ['民谣'], expectTypes: [] },
    { clue: '不是喜剧是悬疑那部', expectContent: ['悬疑'], expectTypes: [] },
    { clue: '不是 React 是 Vue 那篇', expectContent: ['vue'], expectTypes: [] },
    {
      clue: '不是 Zoom 是流星雨文章',
      expectContent: ['流星雨'],
      expectTypes: ['article']
    },
    {
      clue: '不是 Zoom 是流星雨的文章',
      expectContent: ['流星雨'],
      expectTypes: ['article']
    },
    {
      clue: 'not Zoom but the meteor article',
      expectContent: ['meteor'],
      expectTypes: ['article']
    }
  ]

  it.each(positives)(
    '正例 $clue → 干净 content + 类型共存',
    ({ clue, expectContent, expectTypes }) => {
      const slots = extractChineseCorrectionSlots(clue)
      expect(slots.contentTerms.map(t => t.toLowerCase())).toEqual(
        expect.arrayContaining(expectContent.map(t => t.toLowerCase()))
      )
      expect(slots.contentTerms.every(isConceptGrainContentTerm)).toBe(true)
      expect(slots.contentTerms.join('')).not.toMatch(/那篇|那首|那部/)
      if (expectTypes.length > 0) {
        expect(slots.objectTypes).toEqual(expect.arrayContaining(expectTypes))
      }
      const prior = parseRecallClue('Zoom 录制的文章', { nowMs: NOW_MS })
      const applied = applyRulesDialogCorrection(
        clue,
        parseRecallClue(clue, { nowMs: NOW_MS }),
        prior
      )
      expect(applied.contentTerms.map(t => t.toLowerCase())).toEqual(
        expect.arrayContaining(expectContent.map(t => t.toLowerCase()))
      )
      expect(applied.contentTerms.every(isConceptGrainContentTerm)).toBe(true)
    }
  )

  it('负例：纯类型纠正（不是歌是电影）content 空、类型切换', () => {
    const slots = extractChineseCorrectionSlots('记错了，不是歌，是看的电影')
    expect(slots.objectTypes).toEqual(expect.arrayContaining(['video']))
    expect(slots.excludeObjectTypes).toEqual(expect.arrayContaining(['song']))
    expect(slots.contentTerms).toEqual([])
  })

  it('负例：条目指示不升级；无后缀替换不回归', () => {
    const deixis = extractChineseCorrectionSlots('不是这部')
    expect(deixis.itemDeixisOnly).toBe(true)
    const plain = extractChineseCorrectionSlots('不是React是Vue')
    expect(plain.contentTerms.map(t => t.toLowerCase())).toEqual(expect.arrayContaining(['vue']))
    expect(plain.excludeContentTerms.map(t => t.toLowerCase())).toEqual(
      expect.arrayContaining(['react'])
    )
  })
})

describe('recall-correction-recall-ascend · Ca–Cd 分诊探针（J4 账本）', () => {
  it('Ca 新值稀释：纠正后新主题词在 merged content，旧值不残留正词', () => {
    const t1 = mergeTurn(null, 'Zoom 录制的文章')
    const t2 = mergeTurn(t1.merged, '不是 Zoom，是流星雨那篇', ['Zoom 录制的文章'], t1.conditions)
    expect(t2.merged.contentTerms.map(t => t.toLowerCase())).toEqual(
      expect.arrayContaining(['流星雨'])
    )
    expect(t2.merged.contentTerms.map(t => t.toLowerCase())).not.toContain('zoom')
    // 账本：新值 active correction
    const meteor = t2.conditions.find(
      row => row.slot === 'contentTerm' && row.value.includes('流星雨')
    )
    expect(meteor?.active).toBe(true)
  })

  it('Cb 纠正触发清零：纯类型纠正后 content 可空，类型槽落地', () => {
    const t1 = mergeTurn(null, '前几天听过的歌')
    const t2 = mergeTurn(t1.merged, '记错了，不是歌，是看的电影', ['前几天听过的歌'], t1.conditions)
    expect(t2.merged.objectTypes).toEqual(expect.arrayContaining(['video']))
    expect(t2.merged.excludeObjectTypes).toEqual(expect.arrayContaining(['song']))
  })

  it('Cc excluded 误伤：not_x_is_y 硬排除收口 old span，录制不硬杀新条目', () => {
    const prior = parseRecallClue('Zoom 录制的文章', { nowMs: NOW_MS })
    const llmLike = parseRecallClue('不是 Zoom 是流星雨文章', { nowMs: NOW_MS })
    // 模拟 LLM 把「录制」塞进 exclude
    const withExtraExclude = {
      ...llmLike,
      excludeContentTerms: [...(llmLike.excludeContentTerms ?? []), '录制', 'zoom']
    }
    const applied = applyRulesDialogCorrection('不是 Zoom 是流星雨文章', withExtraExclude, prior)
    expect((applied.excludeContentTerms ?? []).map(t => t.toLowerCase())).toEqual(
      expect.arrayContaining(['zoom'])
    )
    expect((applied.excludeContentTerms ?? []).map(t => t.toLowerCase())).not.toContain('录制')
    expect(applied.contentTerms.map(t => t.toLowerCase())).toEqual(
      expect.arrayContaining(['流星雨'])
    )
  })

  it('Cd 纠正链累积：多轮纠正后旧主题仍 exclude、最新主题在正词', () => {
    const t1 = mergeTurn(null, '找 React 文章')
    const t2 = mergeTurn(t1.merged, '不是 React 是 Vue 那篇', ['找 React 文章'], t1.conditions)
    const t3 = mergeTurn(
      t2.merged,
      '不对其实是流星雨那篇',
      ['找 React 文章', '不是 React 是 Vue 那篇'],
      t2.conditions
    )
    expect(t3.merged.contentTerms.map(t => t.toLowerCase())).toEqual(
      expect.arrayContaining(['流星雨'])
    )
    expect((t3.merged.excludeContentTerms ?? []).map(t => t.toLowerCase())).toEqual(
      expect.arrayContaining(['react'])
    )
  })
})

describe('recall-correction-recall-ascend · C3 软窗不硬空（J5）', () => {
  const outMovies = [
    bookmark({
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbb101',
      title: '电影书签 A',
      url: 'https://stream.example.org/a',
      tags: ['video'],
      savedAt: '2026-12-18T12:00:00.000Z'
    }),
    bookmark({
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbb102',
      title: 'Netflix 电影 B',
      url: 'https://www.netflix.com/title/b',
      tags: ['video'],
      savedAt: '2026-12-19T12:00:00.000Z'
    })
  ]
  const inMovie = bookmark({
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbb103',
    title: '窗内电影 C',
    url: 'https://stream.example.org/c',
    tags: ['video'],
    savedAt: '2026-12-28T12:00:00.000Z'
  })
  const song = bookmark({
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa101',
    title: '晴天 - 周杰伦',
    url: 'https://y.qq.com/n/ryqq/songDetail/x',
    tags: ['song'],
    savedAt: '2026-12-14T09:00:00.000Z'
  })

  it('type-only firm video + low recent：窗外同类进 need_a_clue，带时间差异，歌曲硬排除', () => {
    const t1 = mergeTurn(null, '前几天听过的歌')
    const t2 = mergeTurn(t1.merged, '记错了，不是歌，是看的电影', ['前几天听过的歌'], t1.conditions)
    expect(t2.merged.timeConfidence).toBe('low')
    expect(shouldHardFilterByTime(t2.merged)).toBe(false)

    const result = recallByKeywordWithParsedClue(
      [...outMovies, song],
      '记错了，不是歌，是看的电影',
      {
        nowMs: NOW_MS,
        parsed: t2.merged
      }
    )
    expect(result.outcome).toBe('need_a_clue')
    expect(result.topPick).toBeNull()
    const pool = rankedPool(result)
    expect(pool.length).toBeGreaterThanOrEqual(2)
    expect(pool.every(m => !memoryItemMatchesObjectType(m.item, 'song'))).toBe(true)
    expect(pool.every(m => memoryItemMatchesObjectTypeForHardGate(m.item, 'video'))).toBe(true)
    // 明示差异：evidence.time.inRange=false 或 matchedFields（加成后 score 可 ≥18，但不得 top_pick）
    expect(
      pool.some(
        m =>
          m.matchedFields.includes('time_soft_out_of_range') || m.evidence?.time?.inRange === false
      )
    ).toBe(true)
  })

  it('J5 解释层：软窗外卡经 evidence.time 出 recall_proof_time_diff（不新增术语）', () => {
    const t1 = mergeTurn(null, '前几天听过的歌')
    const t2 = mergeTurn(t1.merged, '记错了，不是歌，是看的电影', ['前几天听过的歌'], t1.conditions)
    const result = recallByKeywordWithParsedClue(
      [...outMovies, song],
      '记错了，不是歌，是看的电影',
      {
        nowMs: NOW_MS,
        parsed: t2.merged
      }
    )
    const soft = rankedPool(result).find(
      m => m.matchedFields.includes('time_soft_out_of_range') && m.evidence?.time?.inRange === false
    )
    expect(soft).toBeTruthy()
    const proof = buildRecallCardProof(soft!, testTranslateEn, { nowMs: NOW_MS })
    expect(proof.diffLines.some(line => line.dimension === 'time')).toBe(true)
    const blob = [...proof.matchLines, ...proof.diffLines].map(l => l.text).join(' ')
    // J5 纠错轮2：须含时间差表述（现行 EN：saved … ago (not …)）
    expect(blob).toMatch(/saved .+ ago \(not .+\)/i)
    expect(blob).not.toMatch(/\bSearch\b/)
    expect(blob).not.toContain('搜索')
  })

  it('窗内优先：有窗内同类时窗内可 top_pick，窗外仍可进邻域', () => {
    const t1 = mergeTurn(null, '前几天听过的歌')
    const t2 = mergeTurn(t1.merged, '记错了，不是歌，是看的电影', ['前几天听过的歌'], t1.conditions)
    const result = recallByKeywordWithParsedClue(
      [...outMovies, inMovie, song],
      '记错了，不是歌，是看的电影',
      { nowMs: NOW_MS, parsed: t2.merged }
    )
    const head = result.topPick ?? result.alsoPossible[0]
    expect(head?.item.id).toBe(inMovie.id)
  })

  it('firm 高置信时间负例仍硬筛', () => {
    const range = resolveRelativeTimeRange('yesterday', NOW_MS)
    const parsed: ParsedRecallClue = {
      ...parseRecallClue('昨天看的电影', { nowMs: NOW_MS }),
      timeRange: { ...range, field: 'saved' },
      timeConfidence: 'high',
      objectTypes: ['video'],
      typeAnchor: 'video',
      contentTerms: []
    }
    expect(shouldHardFilterByTime(parsed)).toBe(true)
    const matches = recallMatchesByConstraintNeighborhood([...outMovies, inMovie], parsed, NOW_MS)
    expect(matches.every(m => memoryItemInTimeRange(m.item, parsed.timeRange!))).toBe(true)
  })

  it('探针：song/video 两池硬门不对称（无 tag 净片名 Netflix 不过 video 硬门）', () => {
    const bareNetflix = bookmark({
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbb199',
      title: 'The Night Agent',
      url: 'https://www.netflix.com/title/81476899',
      tags: [],
      savedAt: '2026-12-19T12:00:00.000Z'
    })
    expect(memoryItemMatchesObjectTypeForHardGate(song, 'song')).toBe(true)
    expect(memoryItemMatchesObjectTypeForHardGate(bareNetflix, 'video')).toBe(false)
    expect(memoryItemMatchesObjectTypeForHardGate(outMovies[0]!, 'video')).toBe(true)
  })
})

describe('recall-correction-recall-ascend · A4 升维定义 + 交付单调（J6）', () => {
  /** 真实库形态：tags=bookmark、无 summary、标题无 article 词面（软 false / 硬 true） */
  function realMorphBookmark(input: {
    id: string
    title: string
    url: string
    savedAt?: string
  }): MemoryItem {
    const item = bookmark({
      id: input.id,
      title: input.title,
      url: input.url,
      tags: ['bookmark'],
      savedAt: input.savedAt ?? '2026-12-20T11:00:00.000Z'
    })
    item.clues.tags = ['bookmark']
    delete item.clues.summary
    const blob = `${input.title}`.toLowerCase()
    if (/\barticle\b/.test(blob)) {
      throw new Error(`fixture 标题含 article 词面: ${input.id}`)
    }
    return item
  }

  const overscroll = realMorphBookmark({
    id: 'dddddddd-dddd-4ddd-8ddd-ddddddddd201',
    title: 'CSS overscroll-behavior',
    url: 'https://developer.mozilla.org/en-US/docs/Web/CSS/overscroll-behavior'
  })
  const antTabs = realMorphBookmark({
    id: 'dddddddd-dddd-4ddd-8ddd-ddddddddd202',
    title: 'Ant Design - Components - Tabs',
    url: 'https://ant.design/components/tabs',
    savedAt: '2026-12-19T11:00:00.000Z'
  })
  const anchorPos = realMorphBookmark({
    id: 'dddddddd-dddd-4ddd-8ddd-ddddddddd203',
    title: 'CSS anchor positioning',
    url: 'https://developer.chrome.com/blog/anchor-positioning-api',
    savedAt: '2026-12-18T11:00:00.000Z'
  })

  // 旧 article+summary 夹具：仅覆盖软判定路径，不得替代真实形态
  const softArticleHit = bookmark({
    id: 'dddddddd-dddd-4ddd-8ddd-ddddddddd299',
    title: 'Ant Design - Components - Button',
    url: 'https://ant.design/components/button',
    tags: ['article'],
    summary: 'Button component API for Ant Design UI library',
    savedAt: '2026-12-20T11:00:00.000Z'
  })

  it("Aa 显式标记升维：doesn't matter → ascend_widen", () => {
    const clue = "any frontend framework docs, doesn't matter which"
    expect(clueHasAscendWidenOperator(clue)).toBe(true)
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    expect(parsed.dialogOperators).toContain('ascend_widen')
    const assessment = assessAscendWiden({ clue, parsed })
    expect(assessment.ascend).toBe(true)
    expect(assessment.confidence).toBe('high')
    expect(assessment.signals).toContain('explicit_marker')
  })

  it('Ab 低置信默认升维：真路径 找一类 framework（无显式闭集）', () => {
    const prior = parseRecallClue('React docs', { nowMs: NOW_MS })
    const clue = '找一类 framework'
    // 真路径：parse → applyDialogOperators（非手工拼中间态）
    const parsed = applyDialogOperators(clue, parseRecallClue(clue, { nowMs: NOW_MS }), prior)
    expect(clueHasAscendWidenOperator(clue)).toBe(false)
    expect(parsed.dialogOperators).toContain('ascend_widen')
    const assessment = assessAscendWiden({ clue, parsed, prior })
    expect(assessment.ascend).toBe(true)
    expect(assessment.confidence).toBe('low')
    expect(assessment.signals).toEqual(
      expect.arrayContaining(['hypernym_relax', 'category_replaces_instance'])
    )
  })

  it('J8 负例：some React docs 不升维、线索原样', () => {
    const clue = 'some React docs'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    expect(parsed.dialogOperators ?? []).not.toContain('ascend_widen')
    expect(assessAscendWiden({ clue, parsed }).ascend).toBe(false)
    expect(parsed.raw).toBe(clue)
  })

  it('Ac 无升维信号：精确线索行为不变', () => {
    const clue = 'React concurrent rendering docs'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    expect(parsed.dialogOperators ?? []).not.toContain('ascend_widen')
    const assessment = assessAscendWiden({ clue, parsed })
    expect(assessment.ascend).toBe(false)
  })

  it('真实形态前置：软 false / 硬 true（防夹具漂移假绿）', () => {
    for (const item of [overscroll, antTabs, anchorPos]) {
      expect(item.clues.tags).toEqual(['bookmark'])
      expect(item.clues.summary).toBeUndefined()
      expect(memoryItemMatchesObjectType(item, 'article')).toBe(false)
      expect(memoryItemMatchesObjectTypeForHardGate(item, 'article')).toBe(true)
    }
  })

  it('纠错轮3：真实量级 cos 相对排序出卡 + 单调 + 上限≤5', () => {
    const ascendClue = "any frontend framework docs, doesn't matter which"
    const baseClue = 'frontend framework docs'
    let ascendParsed = parseRecallClue(ascendClue, { nowMs: NOW_MS })
    expect(ascendParsed.dialogOperators).toContain('ascend_widen')
    if (isBroadThemeBrowseClue(ascendParsed, ascendClue)) {
      ascendParsed = applyBroadThemeBrowseNormalization(ascendParsed, ascendClue)
    }
    const baseParsed = parseRecallClue(baseClue, { nowMs: NOW_MS })

    const matches: RecallMatch[] = [
      { item: overscroll, score: 12, matchedFields: ['title'] },
      { item: antTabs, score: 11, matchedFields: ['title'] },
      { item: anchorPos, score: 10, matchedFields: ['title'] }
    ]
    // VM 实测 bge-m3 量级（宽类别升维稀释）
    const realCos = new Map([
      [anchorPos.id, 0.429],
      [antTabs.id, 0.395],
      [overscroll.id, 0.393]
    ])
    for (const cos of realCos.values()) {
      expect(cos).toBeLessThan(HYBRID_STRONG_SEMANTIC_MIN_COSINE)
      expect(cos).toBeGreaterThanOrEqual(ASCEND_RELATIVE_SEMANTIC_MIN_COSINE)
    }

    const ascendResult = buildRecallResult(ascendClue, matches, {
      contentTerms: ascendParsed.contentTerms,
      objectTypes: ascendParsed.objectTypes ?? ['article'],
      matchesObjectType: memoryItemMatchesObjectType,
      matchesObjectTypeForHardGate: memoryItemMatchesObjectTypeForHardGate,
      typeHardGateApplied: false,
      ascendWiden: true,
      allowPureSemanticDelivery: true,
      semanticSimilarityById: realCos
    })
    expect(ascendResult.outcome).toBe('need_a_clue')
    expect(ascendResult.topPick).toBeNull()
    const ascendPool = rankedPool(ascendResult)
    expect(ascendPool.length).toBeGreaterThanOrEqual(3)
    expect(ascendPool.length).toBeLessThanOrEqual(ASCEND_RELATIVE_SEMANTIC_DELIVERY_LIMIT)
    expect(ascendPool.map(m => m.item.id)).toEqual(
      expect.arrayContaining([overscroll.id, antTabs.id, anchorPos.id])
    )
    // 相对路径：仅 embedding，解释不得宣称主题命中
    expect(ascendPool.every(m => m.matchedFields.includes('embedding'))).toBe(true)
    expect(ascendPool.every(m => !m.matchedFields.includes('semantic_only'))).toBe(true)
    const headExplain = explainRecallMatch(
      { clue: ascendClue, matchedFields: ascendPool[0]!.matchedFields },
      testTranslateEn
    )
    expect(headExplain.reasonLine.toLowerCase()).not.toMatch(/contains|含「/)

    // 单调：ascend ⊇ 无算子基线
    const baseResult = buildRecallResult(baseClue, matches, {
      contentTerms: baseParsed.contentTerms,
      objectTypes: baseParsed.objectTypes ?? ['article'],
      typeAnchor: 'article',
      matchesObjectType: memoryItemMatchesObjectType,
      matchesObjectTypeForHardGate: memoryItemMatchesObjectTypeForHardGate,
      typeHardGateApplied: true,
      allowPureSemanticDelivery: true,
      semanticSimilarityById: realCos
    })
    const ascendIds = new Set(ascendPool.map(m => m.item.id))
    for (const id of rankedPool(baseResult).map(m => m.item.id)) {
      expect(ascendIds.has(id)).toBe(true)
    }

    // 上限：造 8 条载体，交付 ≤5
    const extras = Array.from({ length: 5 }, (_, i) =>
      realMorphBookmark({
        id: `dddddddd-dddd-4ddd-8ddd-ddddddddd21${i}`,
        title: `CSS layout note ${i}`,
        url: `https://example.org/css-layout-${i}`
      })
    )
    const wideMatches: RecallMatch[] = [
      ...matches,
      ...extras.map((item, i) => ({ item, score: 9 - i, matchedFields: ['title'] as string[] }))
    ]
    const wideCos = new Map(realCos)
    for (const [i, item] of extras.entries()) {
      wideCos.set(item.id, 0.4 - i * 0.01)
    }
    const capped = buildRecallResult(ascendClue, wideMatches, {
      contentTerms: ascendParsed.contentTerms,
      objectTypes: ['article'],
      matchesObjectType: memoryItemMatchesObjectType,
      matchesObjectTypeForHardGate: memoryItemMatchesObjectTypeForHardGate,
      typeHardGateApplied: false,
      ascendWiden: true,
      allowPureSemanticDelivery: true,
      semanticSimilarityById: wideCos
    })
    expect(rankedPool(capped).length).toBeLessThanOrEqual(ASCEND_RELATIVE_SEMANTIC_DELIVERY_LIMIT)
  })

  it('负例三件：全低于下限空；非载体高 cos 不出；无 ascend 同池不出', () => {
    const matches: RecallMatch[] = [
      { item: overscroll, score: 12, matchedFields: ['title'] },
      { item: antTabs, score: 11, matchedFields: ['title'] }
    ]
    // (a) 载体全在下限以下 → 诚实空
    const belowFloor = buildRecallResult(
      "any frontend framework docs, doesn't matter which",
      matches,
      {
        contentTerms: ['frontend', 'framework'],
        objectTypes: ['article'],
        matchesObjectType: memoryItemMatchesObjectType,
        matchesObjectTypeForHardGate: memoryItemMatchesObjectTypeForHardGate,
        typeHardGateApplied: false,
        ascendWiden: true,
        allowPureSemanticDelivery: true,
        semanticSimilarityById: new Map([
          [overscroll.id, ASCEND_RELATIVE_SEMANTIC_MIN_COSINE - 0.05],
          [antTabs.id, 0.1]
        ])
      }
    )
    expect(rankedPool(belowFloor)).toEqual([])

    // (b) 非载体高 cos → 不出
    const noEvidence = bookmark({
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaa201',
      title: '晴天',
      url: 'https://y.qq.com/x',
      tags: ['song']
    })
    expect(memoryItemMatchesObjectType(noEvidence, 'article')).toBe(false)
    expect(memoryItemMatchesObjectTypeForHardGate(noEvidence, 'article')).toBe(false)
    const nonCarrier = buildRecallResult(
      "any frontend framework docs, doesn't matter which",
      [{ item: noEvidence, score: 12, matchedFields: [] }],
      {
        contentTerms: ['frontend'],
        objectTypes: ['article'],
        matchesObjectType: memoryItemMatchesObjectType,
        matchesObjectTypeForHardGate: memoryItemMatchesObjectTypeForHardGate,
        typeHardGateApplied: false,
        ascendWiden: true,
        allowPureSemanticDelivery: true,
        semanticSimilarityById: new Map([[noEvidence.id, 0.7]]),
        strongSemanticItemIds: new Set([noEvidence.id])
      }
    )
    expect(rankedPool(nonCarrier)).toEqual([])

    // (c) 无 ascend 同池同真实 cos → 不出（新路径不泄漏）
    const noAscend = buildRecallResult('frontend framework docs', matches, {
      contentTerms: ['frontend', 'framework'],
      objectTypes: ['article'],
      matchesObjectType: memoryItemMatchesObjectType,
      matchesObjectTypeForHardGate: memoryItemMatchesObjectTypeForHardGate,
      typeHardGateApplied: false,
      allowPureSemanticDelivery: true,
      semanticSimilarityById: new Map([
        [overscroll.id, 0.429],
        [antTabs.id, 0.395]
      ])
    })
    expect(rankedPool(noAscend)).toEqual([])
  })

  it('精确护栏：M-A3 无 React 库 + 无 ascend 保持诚实空；D 组 expect_empty 不污染', () => {
    // M-A3 allow_empty：库无 React，精确线索不得因相对路径假命中前端近似
    const mA3Clue = 'React concurrent rendering docs'
    const mA3Parsed = parseRecallClue(mA3Clue, { nowMs: NOW_MS })
    expect(mA3Parsed.dialogOperators ?? []).not.toContain('ascend_widen')
    const mA3 = buildRecallResult(
      mA3Clue,
      [
        { item: overscroll, score: 12, matchedFields: ['title'] },
        { item: antTabs, score: 11, matchedFields: ['title'] },
        { item: anchorPos, score: 10, matchedFields: ['title'] }
      ],
      {
        contentTerms: mA3Parsed.contentTerms,
        objectTypes: mA3Parsed.objectTypes ?? ['article'],
        matchesObjectType: memoryItemMatchesObjectType,
        matchesObjectTypeForHardGate: memoryItemMatchesObjectTypeForHardGate,
        typeHardGateApplied: false,
        allowPureSemanticDelivery: true,
        semanticSimilarityById: new Map([
          [overscroll.id, 0.429],
          [antTabs.id, 0.395],
          [anchorPos.id, 0.393]
        ])
      }
    )
    expect(rankedPool(mA3)).toEqual([])

    // D 组 expect_empty：无升维算子的空期望线索，同池真实 cos 不得被新路径污染
    const dEmptyClue = 'quantum chromodynamics lattice notes'
    const dParsed = parseRecallClue(dEmptyClue, { nowMs: NOW_MS })
    expect(dParsed.dialogOperators ?? []).not.toContain('ascend_widen')
    const dEmpty = buildRecallResult(
      dEmptyClue,
      [{ item: overscroll, score: 12, matchedFields: ['title'] }],
      {
        contentTerms: dParsed.contentTerms.length > 0 ? dParsed.contentTerms : ['quantum'],
        objectTypes: ['article'],
        matchesObjectType: memoryItemMatchesObjectType,
        matchesObjectTypeForHardGate: memoryItemMatchesObjectTypeForHardGate,
        typeHardGateApplied: false,
        allowPureSemanticDelivery: true,
        semanticSimilarityById: new Map([[overscroll.id, 0.42]])
      }
    )
    expect(rankedPool(dEmpty)).toEqual([])
  })

  it('旧高 cos 夹具：纯语义出口仍覆盖（不得替代真实量级用例）', () => {
    expect(memoryItemMatchesObjectType(softArticleHit, 'article')).toBe(true)
    const softPath = buildRecallResult(
      "any frontend framework docs, doesn't matter which",
      [{ item: softArticleHit, score: 12, matchedFields: ['summary'] }],
      {
        contentTerms: ['frontend', 'framework'],
        objectTypes: ['article'],
        matchesObjectType: memoryItemMatchesObjectType,
        matchesObjectTypeForHardGate: memoryItemMatchesObjectTypeForHardGate,
        typeHardGateApplied: false,
        ascendWiden: true,
        allowPureSemanticDelivery: true,
        semanticSimilarityById: new Map([[softArticleHit.id, 0.65]]),
        pureSemanticMinCosine: HYBRID_PURE_SEMANTIC_DELIVERY_MIN_COSINE
      }
    )
    expect(rankedPool(softPath).map(m => m.item.id)).toContain(softArticleHit.id)
    expect(rankedPool(softPath)[0]?.matchedFields).toContain('semantic_only')
  })
})

describe('recall-correction-recall-ascend · time 字段层（J7）', () => {
  it('去年存的 → saved', () => {
    const parsed = parseRecallClue('去年存的那篇文章', { nowMs: NOW_MS })
    expect(resolveRecallTimeField('去年存的那篇文章')).toBe('saved')
    expect(parsed.timeRange?.field).toBe('saved')
  })

  it('去年的文章无 published 存储 → ambiguous/降软，不硬门', () => {
    expect(resolveRecallTimeField('去年的文章')).toBe('ambiguous')
    const parsed = parseRecallClue('去年的文章', { nowMs: NOW_MS })
    if (parsed.timeRange) {
      expect(parsed.timeRange.field).toBe('ambiguous')
      expect(parsed.timeConfidence).toBe('low')
      expect(shouldHardFilterByTime(parsed)).toBe(false)
    }
  })

  it('去年那篇 → ambiguous 不硬门；昨天文章默认 saved 可硬筛', () => {
    expect(resolveRecallTimeField('去年那篇')).toBe('ambiguous')
    expect(resolveRecallTimeField('昨天的文章')).toBe('saved')
  })

  it('跨字段纠正：存的→发表的 移 field，不 excluded/overridden 挡期望', () => {
    const t1 = mergeTurn(null, '去年存的文章')
    expect(t1.merged.timeRange?.field).toBe('saved')
    const t2 = mergeTurn(t1.merged, '不对，是去年发表的我今年才存', ['去年存的文章'], t1.conditions)
    // 发表 → published；无存储时降软，不得硬筛挡今年才存的条目
    if (t2.merged.timeRange) {
      expect(t2.merged.timeRange.field).toBe('published')
      expect(shouldHardFilterByTime(t2.merged)).toBe(false)
    }
    const thisYear = bookmark({
      id: 'ffffffff-ffff-4fff-8fff-fffffffff201',
      title: '去年发表今年才存',
      url: 'https://example.org/published-then-saved',
      tags: ['article'],
      savedAt: '2026-06-01T10:00:00.000Z'
    })
    expect(memoryItemInTimeRange(thisYear, { ...t1.merged.timeRange!, field: 'published' })).toBe(
      false
    )
  })

  it('听过/看过 → saved 行为侧口径', () => {
    expect(resolveRecallTimeField('前几天听过的歌')).toBe('saved')
    expect(resolveRecallTimeField('前几天看过的电影')).toBe('saved')
  })
})

describe('recall-correction-recall-ascend · A09–A12 article 同构探针（只读）', () => {
  it('article 硬门：无 article tag 的书签载体仍可过 hardGate（与 video 不对称）', () => {
    const bareArticle = bookmark({
      id: 'ffffffff-ffff-4fff-8fff-fffffffff301',
      title: 'Some long essay about glaciers',
      url: 'https://example.org/articles/glacier',
      tags: [],
      savedAt: '2026-12-15T10:00:00.000Z'
    })
    const withTag = bookmark({
      id: 'ffffffff-ffff-4fff-8fff-fffffffff302',
      title: 'Tagged essay',
      url: 'https://example.org/articles/tagged',
      tags: ['article'],
      savedAt: '2026-12-15T10:00:00.000Z'
    })
    const bareVideo = bookmark({
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbb301',
      title: 'Some show title',
      url: 'https://www.netflix.com/title/1',
      tags: [],
      savedAt: '2026-12-15T10:00:00.000Z'
    })
    // article 有载体兜底；video 无 → 形态互异，本批停追标注
    expect(memoryItemMatchesObjectTypeForHardGate(bareArticle, 'article')).toBe(true)
    expect(memoryItemMatchesObjectTypeForHardGate(withTag, 'article')).toBe(true)
    expect(memoryItemMatchesObjectTypeForHardGate(bareVideo, 'video')).toBe(false)
  })
})
