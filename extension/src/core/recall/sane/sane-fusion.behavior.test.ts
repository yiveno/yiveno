/**
 * SANE 融合层行为测：融合序、abstain 门、protected 不跳过、超时回落、引用校验、几何固定。
 */

import { describe, expect, it, vi } from 'vitest'

import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'
import {
  applySaneFusionToResult,
  rankedIdsFromRecallResult
} from '@/core/recall/sane/apply-sane-fusion-to-result'
import {
  buildSaneSynopsisMessages,
  shuffleSaneCandidates
} from '@/core/recall/sane/build-sane-synopsis'
import {
  completeSaneFusion,
  prepareSanePendingResult,
  runSaneFusionFill
} from '@/core/recall/sane/complete-sane-fusion'
import { applySaneAbstainGate, fuseA0PrefixA1Fill } from '@/core/recall/sane/fuse-sane-ranking'
import { parseSaneSelection } from '@/core/recall/sane/parse-sane-selection'
import { planSaneResultSlots } from '@/core/recall/sane/sane-result-slots'
import { shouldTriggerSane } from '@/core/recall/sane/should-trigger-sane'
import { HostedCompleteError } from '@/core/recall/understand/clue-llm-failure-kind'

function match(id: string, score: number, title = id): RecallMatch {
  const item = createBookmarkMemoryItem({
    ownerId: '00000000-0000-4000-8000-0000000000aa',
    sourceLocalProfileId: '00000000-0000-4000-8000-0000000000bb',
    payload: {
      title,
      url: `https://example.com/${id}`,
      domain: 'example.com',
      chromeBookmarkId: `bm-${id}`
    }
  })
  return {
    item: { ...item, id },
    score,
    matchedFields: ['title']
  }
}

function a0Result(ids: string[]): RecallResult {
  const matches = ids.map((id, i) => match(id, 100 - i))
  return {
    outcome: matches.length > 0 ? 'top_pick' : 'no_match',
    topPick: matches[0] ?? null,
    alsoPossible: matches.slice(1),
    totalRankedCount: matches.length,
    clue: 'test clue'
  }
}

describe('SANE 融合序', () => {
  it('ranked = A0[:1] ⊕ A1 selected（去重）⊕ A0 余量，截 top5；top1 永不被 A1 替换', () => {
    const fused = fuseA0PrefixA1Fill(
      ['a0', 'a0b', 'a0c', 'a0d', 'a0e'],
      ['a1x', 'a0', 'a1y', 'a1z'],
      false
    )
    expect(fused[0]).toBe('a0')
    expect(fused).toEqual(['a0', 'a1x', 'a1y', 'a1z', 'a0b'])
  })

  it('A1 abstain 不并入 A1 id，仍保留 A0 前缀填充', () => {
    const fused = fuseA0PrefixA1Fill(['a0', 'x'], ['evil'], true)
    expect(fused).toEqual(['a0', 'x'])
  })
})

describe('SANE abstain 门', () => {
  it('abstain ∧ !protected → 诚实空', () => {
    const gated = applySaneAbstainGate({
      a0Top: ['a0', 'x'],
      a1Selected: ['a1'],
      abstain: true,
      keywordLeaderProtected: false
    })
    expect(gated.mode).toBe('abstain_empty')
    expect(gated.rankedIds).toEqual([])
  })

  it('abstain ∧ protected → 保留 top1', () => {
    const gated = applySaneAbstainGate({
      a0Top: ['a0', 'x'],
      a1Selected: ['a1'],
      abstain: true,
      keywordLeaderProtected: true
    })
    expect(gated.mode).toBe('abstain_keep_top1')
    expect(gated.rankedIds).toEqual(['a0'])
  })

  it('applySaneFusionToResult 两分支写回 outcome', () => {
    const a0 = a0Result(['a0', 'b', 'c'])
    const empty = applySaneFusionToResult({
      a0Result: a0,
      a1SelectedIds: [],
      abstain: true,
      keywordLeaderProtected: false,
      meta: { status: 'applied' }
    })
    expect(empty.outcome).toBe('no_match')
    expect(empty.topPick).toBeNull()
    expect(empty.saneFusion?.mode).toBe('abstain_empty')

    const keep = applySaneFusionToResult({
      a0Result: a0,
      a1SelectedIds: [],
      abstain: true,
      keywordLeaderProtected: true,
      meta: { status: 'applied' }
    })
    expect(keep.topPick?.item.id).toBe('a0')
    expect(keep.alsoPossible).toEqual([])
    expect(keep.saneFusion?.mode).toBe('abstain_keep_top1')
  })
})

describe('SANE protected 不跳过触发', () => {
  it('protected=true 的检索结果仍 trigger', () => {
    const decision = shouldTriggerSane({
      result: a0Result(['a0', 'b']),
      online: true,
      hasCompleter: true,
      skip: false
    })
    expect(decision.trigger).toBe(true)
    expect(decision.reason).toBe('retrieval_path')
  })

  it('危机 / 身份 / 非检索永不触发', () => {
    for (const emptyKind of ['crisis_support', 'chitchat', 'rejected_noise'] as const) {
      const decision = shouldTriggerSane({
        result: {
          ...a0Result([]),
          outcome: 'no_match',
          emptyKind,
          assistantReply: 'canned'
        },
        online: true,
        hasCompleter: true,
        skip: false
      })
      expect(decision.trigger, emptyKind).toBe(false)
    }
  })
})

describe('SANE 超时回落', () => {
  it('超时 → status=fallback，邻域保持 A0', async () => {
    const a0 = a0Result(['a0', 'b', 'c'])
    const complete = vi.fn(
      () =>
        new Promise<string>(resolve => {
          setTimeout(() => resolve('{"selectedIds":["2"],"abstain":false}'), 50)
        })
    )
    const { result, meta } = await runSaneFusionFill({
      a0Result: a0,
      query: 'clue',
      complete,
      online: true,
      skip: false,
      keywordLeader: {
        leaderId: 'a0',
        leaderScore: 40,
        margin: 20,
        protected: true
      },
      timeoutMs: 5
    })
    expect(meta.status).toBe('fallback')
    expect(meta.fallbackReason).toBe('timeout')
    expect(rankedIdsFromRecallResult(result)).toEqual(['a0', 'b', 'c'])
    expect(result.saneFusion?.status).toBe('fallback')
  })

  it('HostedCompleteError 配额 → 静默回落 A0', async () => {
    const a0 = a0Result(['a0'])
    const complete = vi.fn(async () => {
      throw new HostedCompleteError('quota_monthly', 'quota_exceeded')
    })
    const { result, meta } = await runSaneFusionFill({
      a0Result: a0,
      query: 'clue',
      complete,
      online: true,
      skip: false,
      keywordLeader: {
        leaderId: null,
        leaderScore: 0,
        margin: 0,
        protected: false
      }
    })
    expect(meta.status).toBe('fallback')
    expect(meta.fallbackReason).toBe('quota_monthly')
    expect(result.topPick?.item.id).toBe('a0')
  })
})

describe('SANE 引用校验', () => {
  it('非法 selectedIds 丢弃；合法保留；全非法 → parse 失败', () => {
    const idMap = { '1': 'real-a', '2': 'real-b' }
    const ok = parseSaneSelection('{"selectedIds":["1","99","2","1"],"abstain":false}', {
      idMap,
      candidateIdSet: new Set(['real-a', 'real-b'])
    })
    expect(ok.ok).toBe(true)
    expect(ok.selectedIds).toEqual(['real-a', 'real-b'])

    const bad = parseSaneSelection('{"selectedIds":["99","88"],"abstain":false}', {
      idMap,
      candidateIdSet: new Set(['real-a', 'real-b'])
    })
    expect(bad.ok).toBe(false)
    expect(bad.selectedIds).toEqual([])
  })

  it('abstain=true 清空 selectedIds', () => {
    const parsed = parseSaneSelection('{"selectedIds":["1"],"abstain":true}', {
      idMap: { '1': 'a' }
    })
    expect(parsed.ok).toBe(true)
    expect(parsed.abstain).toBe(true)
    expect(parsed.selectedIds).toEqual([])
  })
})

describe('SANE 几何固定', () => {
  it('pending 与有结果同槽数；仅 filled/placeholder 比例变', () => {
    const pending = planSaneResultSlots({ rankedCount: 1, pending: true })
    const filled = planSaneResultSlots({ rankedCount: 5, pending: false })
    expect(pending.totalSlots).toBe(filled.totalSlots)
    expect(pending.totalSlots).toBe(5)
    expect(pending.filledSlots).toBe(1)
    expect(pending.placeholderSlots).toBe(4)
    expect(filled.placeholderSlots).toBe(0)
  })

  it('abstain 空结果仍占满固定槽（对照缺省态）', () => {
    const empty = planSaneResultSlots({ rankedCount: 0, pending: false })
    expect(empty.totalSlots).toBe(5)
    expect(empty.placeholderSlots).toBe(5)
  })
})

describe('SANE prepare + complete 端到端', () => {
  it('离线 → 不触发，fallback', () => {
    const prepared = prepareSanePendingResult({
      a0Result: a0Result(['a0']),
      query: 'clue',
      complete: vi.fn(),
      online: false,
      skip: false,
      keywordLeader: {
        leaderId: null,
        leaderScore: 0,
        margin: 0,
        protected: false
      }
    })
    expect(prepared.shouldRun).toBe(false)
    expect(prepared.meta.status).toBe('fallback')
  })

  it('成功选序 → 融合且 top1 不变；synopsis 不含分数字段', async () => {
    const a0 = a0Result(['a0', 'b', 'c', 'd', 'e'])
    const built = buildSaneSynopsisMessages('clue', [
      {
        id: 'a0',
        type: 'bookmark',
        domain: 'example.com',
        date: '2026-01-01',
        title: 'A0',
        note: '',
        excerpt: 'alpha'
      },
      {
        id: 'x',
        type: 'bookmark',
        domain: 'example.com',
        date: '2026-01-01',
        title: 'X',
        note: '',
        excerpt: 'bravo'
      }
    ])
    // 候选行不含原生分 / RRF 序；system 可出现 “scores” 禁令字面
    expect(built.messages[1]?.content).not.toMatch(/\brrf\b|rrfRank|keywordScore|nativeScore/i)
    expect(built.messages[1]?.content).toMatch(/type=bookmark/)

    const shuffled = shuffleSaneCandidates([{ id: 'a0' }, { id: 'b' }, { id: 'c' }], () => 0)
    expect(shuffled).toHaveLength(3)

    const complete = vi.fn(async () => '{"selectedIds":["2","3"],"abstain":false}')
    const { result, meta } = await completeSaneFusion({
      a0Result: a0,
      query: 'clue',
      complete,
      online: true,
      skip: false,
      keywordLeader: {
        leaderId: 'a0',
        leaderScore: 40,
        margin: 20,
        protected: true
      },
      shuffleRng: () => 0
    })
    expect(meta.status).toBe('applied')
    expect(meta.called).toBe(true)
    expect(result.topPick?.item.id).toBe('a0')
    expect(rankedIdsFromRecallResult(result)[0]).toBe('a0')
    expect(complete).toHaveBeenCalledWith(
      expect.any(Array),
      expect.objectContaining({ taskKind: 'sane_synopsis' })
    )
  })
})
