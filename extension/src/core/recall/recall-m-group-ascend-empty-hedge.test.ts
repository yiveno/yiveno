/**
 * 批次 recall-m-group-ascend-empty-hedge：升维/空结果放宽/对冲类型替代不变量 I1–I6。
 */

import { describe, expect, it } from 'vitest'

import {
  createBookmarkMemoryItem,
  createTextExcerptMemoryItem
} from '@/core/memory/create-memory-item'
import type { MemoryItem } from '@/core/memory/memory-item'
import { applyRulesDialogCorrection } from '@/core/recall/dialog-correction'
import { explainRecallMatch } from '@/core/recall/explain-recall-match'
import {
  mergeRecallDialogTurn,
  mergeParsedRecallClues
} from '@/core/recall/merge-recall-dialog-turn'
import {
  applyParsedClueScoreBoosts,
  recallMatchesByConstraintNeighborhood,
  shouldRecallByConstraintNeighborhood
} from '@/core/recall/orchestrate-keyword-recall'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import { applyBroadThemeBrowseNormalization } from '@/core/recall/broad-theme-browse'
import {
  collectThreadAnchorTerms,
  shouldOfferThreadPivotConfirm
} from '@/core/recall/should-offer-thread-pivot-confirm'
import { applyStalePenaltiesToMatches } from '@/core/recall/keyword-filter'
import { testTranslateEn } from '@/core/i18n/test-translate-en'

const OWNER = '11111111-1111-4111-8111-111111111111'
const PROFILE = '22222222-2222-4222-8222-222222222222'
const NOW_MS = Date.parse('2026-12-31T12:00:00.000Z')

const OPERATOR_FRAGMENTS = [
  '都行',
  '也行',
  '随便',
  '无所谓',
  '想起来了',
  '来着',
  '确定',
  'any',
  'doesn',
  't',
  'matter',
  'which',
  'whatever'
]

function bookmark(input: {
  id: string
  title: string
  url: string
  tags?: string[]
  savedAt?: string
}): MemoryItem {
  const savedAt = input.savedAt ?? '2026-12-28T10:00:00.000Z'
  const item = createBookmarkMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    now: () => savedAt,
    payload: { title: input.title, url: input.url },
    ...(input.tags ? { clues: { tags: input.tags } } : {})
  })
  item.id = input.id
  if (input.tags) {
    item.clues.tags = [...new Set([...input.tags, 'bookmark'])]
  }
  return item
}

function excerpt(input: {
  id: string
  title: string
  text: string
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
      sourceUrl: 'https://example.com/x',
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

function mergeTurn(
  accumulated: ReturnType<typeof parseRecallClue> | null,
  utterance: string,
  prior: string[] = [],
  conditions: Parameters<typeof mergeRecallDialogTurn>[0]['priorConditions'] = []
) {
  const currentParsed = parseRecallClue(utterance, { nowMs: NOW_MS })
  return mergeRecallDialogTurn({
    accumulated,
    currentParsed,
    currentUtterance: utterance,
    priorUserUtterances: prior,
    priorConditions: conditions,
    nowMs: NOW_MS
  })
}

function expectNoOperatorFragments(terms: readonly string[], clue: string): void {
  const lower = terms.map(t => t.toLowerCase())
  for (const frag of OPERATOR_FRAGMENTS) {
    expect(lower, `${clue} 禁残片 ${frag}`).not.toContain(frag.toLowerCase())
  }
}

describe('recall-m-group-ascend-empty-hedge · I1 parse 算子残片剥离', () => {
  const cases: Array<{
    clue: string
    expectTerms?: string[]
    expectTypes?: string[]
    expectOps?: string[]
    certaintyType?: { type: string; value: string }
  }> = [
    {
      clue: '前端都行',
      expectTerms: ['前端'],
      expectOps: ['ascend_widen']
    },
    {
      clue: '那视频也行',
      expectTerms: [],
      expectTypes: ['video'],
      expectOps: ['ascend_widen']
    },
    {
      clue: '想起来了，CSS 的',
      expectTerms: ['css']
    },
    {
      clue: '存的歌，确定',
      expectTerms: [],
      expectTypes: ['song'],
      certaintyType: { type: 'song', value: 'firm' }
    },
    {
      clue: '好像是电影来着？',
      expectTerms: [],
      expectTypes: ['video'],
      expectOps: ['hedge_type_substitute'],
      certaintyType: { type: 'video', value: 'hedge' }
    },
    {
      clue: "any frontend framework docs, doesn't matter which",
      expectTerms: ['frontend', 'framework'],
      expectTypes: ['article'],
      expectOps: ['ascend_widen']
    },
    // 库外同类构造句（类级）
    {
      clue: '随便哪篇前端的都行',
      expectTerms: ['前端'],
      expectOps: ['ascend_widen']
    },
    {
      clue: 'maybe it was a video?',
      expectTerms: [],
      expectTypes: ['video'],
      expectOps: ['hedge_type_substitute'],
      certaintyType: { type: 'video', value: 'hedge' }
    }
  ]

  for (const row of cases) {
    it(`I1 ${row.clue}`, () => {
      const parsed = parseRecallClue(row.clue, { nowMs: NOW_MS })
      expectNoOperatorFragments(parsed.contentTerms, row.clue)
      if (row.expectTerms) {
        expect(parsed.contentTerms.map(t => t.toLowerCase())).toEqual(
          row.expectTerms.map(t => t.toLowerCase())
        )
      }
      if (row.expectTypes) {
        expect(parsed.objectTypes).toEqual(expect.arrayContaining(row.expectTypes))
      }
      if (row.expectOps) {
        expect(parsed.dialogOperators).toEqual(expect.arrayContaining(row.expectOps))
      }
      if (row.certaintyType) {
        expect(parsed.certainty?.objectTypes?.[row.certaintyType.type]).toBe(
          row.certaintyType.value
        )
      }
    })
  }
})

describe('recall-m-group-ascend-empty-hedge · I3 merge+pivot', () => {
  it('Ant Design 组件→前端都行→想起来了，CSS 的：不弹 pivot，终态仅 css', () => {
    const t1 = mergeTurn(null, 'Ant Design 组件')
    const anchors1 = collectThreadAnchorTerms({ contentTerms: t1.merged.contentTerms })
    expect(
      shouldOfferThreadPivotConfirm({
        clue: '前端都行',
        anchorTerms: anchors1,
        lastSubmitAtMs: NOW_MS,
        nowMs: NOW_MS
      })
    ).toBe(false)
    const t2 = mergeTurn(t1.merged, '前端都行', ['Ant Design 组件'], t1.conditions)
    const anchors2 = collectThreadAnchorTerms({ contentTerms: t2.merged.contentTerms })
    expect(
      shouldOfferThreadPivotConfirm({
        clue: '想起来了，CSS 的',
        anchorTerms: anchors2,
        lastSubmitAtMs: NOW_MS,
        nowMs: NOW_MS
      })
    ).toBe(false)
    const t3 = mergeTurn(
      t2.merged,
      '想起来了，CSS 的',
      ['Ant Design 组件', '前端都行'],
      t2.conditions
    )
    expect(t3.merged.contentTerms.map(t => t.toLowerCase())).toEqual(['css'])
    expectNoOperatorFragments(t3.merged.contentTerms, '想起来了，CSS 的')
  })

  it('存的播客→那视频也行：不弹 pivot，合并后可进约束邻域', () => {
    const t1 = mergeTurn(null, '存的播客')
    expect(
      shouldOfferThreadPivotConfirm({
        clue: '那视频也行',
        anchorTerms: collectThreadAnchorTerms({ contentTerms: t1.merged.contentTerms }),
        lastSubmitAtMs: NOW_MS,
        nowMs: NOW_MS
      })
    ).toBe(false)
    const t2 = mergeTurn(t1.merged, '那视频也行', ['存的播客'], t1.conditions)
    expect(t2.merged.contentTerms).toEqual([])
    expect(t2.merged.objectTypes).toEqual(['video'])
    expect(shouldRecallByConstraintNeighborhood(t2.merged)).toBe(true)
  })

  it('存的歌，确定→好像是电影来着：无残片、video hedge、旧 song 不硬排除', () => {
    const t1 = mergeTurn(null, '存的歌，确定')
    expect(t1.merged.certainty?.objectTypes?.song).toBe('firm')
    const t2 = mergeTurn(t1.merged, '好像是电影来着？', ['存的歌，确定'], t1.conditions)
    expect(t2.merged.contentTerms).toEqual([])
    expect(t2.merged.objectTypes).toEqual(expect.arrayContaining(['video']))
    expect(t2.merged.certainty?.objectTypes?.video).toBe('hedge')
    expect(t2.merged.excludeObjectTypes ?? []).not.toContain('song')
    expect(t2.merged.dialogOperators).toEqual(expect.arrayContaining(['hedge_type_substitute']))
  })

  it('真新话题仍弹 pivot（负例）', () => {
    const t1 = mergeTurn(null, 'Ant Design 组件')
    expect(
      shouldOfferThreadPivotConfirm({
        clue: 'Yellowstone hiking trails guide',
        anchorTerms: collectThreadAnchorTerms({ contentTerms: t1.merged.contentTerms }),
        lastSubmitAtMs: NOW_MS,
        nowMs: NOW_MS
      })
    ).toBe(true)
  })
})

describe('recall-m-group-ascend-empty-hedge · I2 放宽单调性', () => {
  it('升维轮硬门条件集合只减不增（content 细词退出硬佐证）', () => {
    const beforeParsed = parseRecallClue('Ant Design 组件', { nowMs: NOW_MS })
    const t1 = mergeTurn(null, 'Ant Design 组件')
    const t2 = mergeTurn(t1.merged, '前端都行', ['Ant Design 组件'], t1.conditions)
    expect(t2.merged.dialogOperators).toContain('ascend_widen')
    // 硬门 content 条件：升维后不得保留 prior 全部细词并集（只减不增）
    const beforeHard = new Set(beforeParsed.contentTerms.map(t => t.toLowerCase()))
    const afterHard = new Set(t2.merged.contentTerms.map(t => t.toLowerCase()))
    expect(afterHard.size).toBeLessThan(beforeHard.size)
    for (const term of afterHard) {
      // 升维后新主题词可出现；不得把 prior 细词全集继续当硬佐证
      expect(beforeHard.has(term) && afterHard.size >= beforeHard.size).toBe(false)
    }
    // prior 细词 ant/design/组件 不得仍全部硬挂
    expect([...beforeHard].every(term => afterHard.has(term))).toBe(false)
  })
})

describe('recall-m-group-ascend-empty-hedge · I4 firm 纠正硬排除不变（负例）', () => {
  it('记错了，不是歌，是电影 → song 硬 exclude', () => {
    const t1 = mergeTurn(null, '前几天听过的歌')
    const corrected = applyRulesDialogCorrection(
      '记错了，不是歌，是电影',
      parseRecallClue('记错了，不是歌，是电影', { nowMs: NOW_MS }),
      t1.merged
    )
    const t2 = mergeRecallDialogTurn({
      accumulated: t1.merged,
      currentParsed: corrected,
      currentUtterance: '记错了，不是歌，是电影',
      priorUserUtterances: ['前几天听过的歌'],
      priorConditions: t1.conditions,
      nowMs: NOW_MS
    })
    expect(t2.merged.excludeObjectTypes).toEqual(expect.arrayContaining(['song']))
    expect(t2.merged.objectTypes).toEqual(expect.arrayContaining(['video']))
  })
})

describe('recall-m-group-ascend-empty-hedge · I5 对冲约束交付保序', () => {
  it('有 video 证据排在无证据之前；无证据不带类型解释；stale/boost 不冲毁分层', () => {
    const withEvidence = bookmark({
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbb001',
      title: 'Interstellar movie analysis',
      url: 'https://www.youtube.com/watch?v=interstellar',
      tags: ['video'],
      savedAt: '2026-12-20T10:00:00.000Z' // 更旧
    })
    const noEvidence = excerpt({
      id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbb002',
      title: 'Random diary note',
      text: 'Personal thoughts unrelated to film',
      savedAt: '2026-12-30T10:00:00.000Z', // 更新，易被近因抬升
      tags: []
    })
    const parsed = parseRecallClue('好像是电影来着？', { nowMs: NOW_MS })
    expect(parsed.certainty?.objectTypes?.video).toBe('hedge')

    let matches = recallMatchesByConstraintNeighborhood([noEvidence, withEvidence], parsed, NOW_MS)
    // 人为放大无证据分 + stale，模拟下游冲毁
    matches = applyStalePenaltiesToMatches(
      matches.map(match => {
        const boosted = applyParsedClueScoreBoosts(match, parsed, NOW_MS)
        if (match.item.id === noEvidence.id) {
          return { ...boosted, score: boosted.score + 100 }
        }
        return boosted
      }),
      undefined,
      undefined
    )
    matches.sort((left, right) => {
      const tierLeft = left.deliveryOrderTier
      const tierRight = right.deliveryOrderTier
      if (tierLeft !== undefined && tierRight !== undefined && tierLeft !== tierRight) {
        return tierLeft - tierRight
      }
      return right.score - left.score
    })

    expect(matches[0]?.item.id).toBe(withEvidence.id)
    expect(matches.map(m => m.item.id).indexOf(withEvidence.id)).toBeLessThan(
      matches.map(m => m.item.id).indexOf(noEvidence.id)
    )

    const evidenceExplain = explainRecallMatch(
      {
        clue: '好像是电影来着？',
        matchedFields: matches.find(m => m.item.id === withEvidence.id)!.matchedFields
      },
      testTranslateEn
    )
    expect(evidenceExplain.primary.toLowerCase()).toContain('type')

    const noEvidenceMatch = matches.find(m => m.item.id === noEvidence.id)!
    expect(noEvidenceMatch.matchedFields).not.toContain('constraint_neighborhood')
    const noEvidenceExplain = explainRecallMatch(
      {
        clue: '好像是电影来着？',
        matchedFields: noEvidenceMatch.matchedFields
      },
      testTranslateEn
    )
    expect(noEvidenceExplain.primary.toLowerCase()).not.toContain('fits this type')
  })
})

describe('recall-m-group-ascend-empty-hedge · I6 单轮升维宽浏览', () => {
  it("any frontend framework docs, doesn't matter which → 去锚、主题保留、无算子残片", () => {
    const clue = "any frontend framework docs, doesn't matter which"
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    const next = applyBroadThemeBrowseNormalization(parsed, clue)
    expect(next.typeAnchor).toBeUndefined()
    expect(next.contentTerms.map(t => t.toLowerCase())).toEqual(
      expect.arrayContaining(['frontend', 'framework'])
    )
    expectNoOperatorFragments(next.contentTerms, clue)
  })

  it('无算子精确线索行为不变（负例）', () => {
    const clue = '找首歌'
    const parsed = parseRecallClue(clue, { nowMs: NOW_MS })
    const next = applyBroadThemeBrowseNormalization(parsed, clue)
    expect(next.typeAnchor).toBe('song')
    expect(parsed.dialogOperators ?? []).toEqual([])
  })
})

describe('recall-m-group-ascend-empty-hedge · merge 升维不清线程', () => {
  it('前端都行 与 prior 合并不触发 topicSwitch 清空类型外槽', () => {
    const prior = parseRecallClue('Ant Design 组件', { nowMs: NOW_MS })
    const current = parseRecallClue('前端都行', { nowMs: NOW_MS })
    const merged = mergeParsedRecallClues(prior, current, 'Ant Design 组件 前端都行')
    expect(merged.contentTerms.map(t => t.toLowerCase())).toEqual(['前端'])
    expect(merged.dialogOperators).toContain('ascend_widen')
  })
})
