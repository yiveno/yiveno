/**
 * SANE 融合层行为测：融合序、abstain 门、写回卡数、熔断、互斥、超时 abort、几何。
 */

import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'

import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'
import {
  applySaneFusionToResult,
  rankedIdsFromRecallResult,
  resolveSaneCandidatePool,
  SANE_CANDIDATE_POOL_LIMIT
} from '@/core/recall/sane/apply-sane-fusion-to-result'
import {
  buildSaneSynopsisMessages,
  shuffleSaneCandidates
} from '@/core/recall/sane/build-sane-synopsis'
import {
  completeSaneFusion,
  prepareSanePendingResult,
  resolveSaneFallbackReason,
  runSaneFusionFill
} from '@/core/recall/sane/complete-sane-fusion'
import { fuseA0PrefixA1Fill } from '@/core/recall/sane/fuse-sane-ranking'
import { parseSaneSelection } from '@/core/recall/sane/parse-sane-selection'
import {
  getSaneFusionCircuitState,
  recordSaneFusionCircuitFailure,
  recordSaneFusionCircuitSuccess,
  resetSaneFusionCircuitForTests,
  SANE_CIRCUIT_FAILURE_THRESHOLD
} from '@/core/recall/sane/sane-fusion-circuit-breaker'
import { planSaneResultSlots } from '@/core/recall/sane/sane-result-slots'
import { shouldTriggerSane } from '@/core/recall/sane/should-trigger-sane'
import { HostedCompleteError } from '@/core/recall/understand/clue-llm-failure-kind'
import {
  applySaneFusionTurnUpdate,
  rankedMatchesForSaneTurn,
  shouldAcceptSaneFusionUpdate
} from '@/pages/sidepanel/apply-sane-fusion-turn-update'
import type { AssistantTurn } from '@/pages/sidepanel/recall-conversation-types'
import type { RecallCardModel } from '@/pages/sidepanel/RecallResultCard.vue'

/** 行为测用最小卡面（只断言 id/顺序）。 */
function stubCard(id: string, _rank: number): RecallCardModel {
  return {
    id,
    itemKind: 'bookmark',
    title: id,
    subtitle: '',
    url: `https://example.com/${id}`,
    typeLabel: 'bookmark',
    titleParts: [{ text: id }],
    subtitleParts: [],
    excerptParts: [],
    noteParts: []
  } as unknown as RecallCardModel
}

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

function a0Result(ids: string[], outcome: RecallResult['outcome'] = 'top_pick'): RecallResult {
  const matches = ids.map((id, i) => match(id, 100 - i))
  if (outcome === 'need_a_clue') {
    return {
      outcome: 'need_a_clue',
      topPick: null,
      alsoPossible: matches,
      totalRankedCount: matches.length,
      clue: 'test clue'
    }
  }
  return {
    outcome: matches.length > 0 ? outcome : 'no_match',
    topPick: matches[0] ?? null,
    alsoPossible: matches.slice(1),
    totalRankedCount: matches.length,
    clue: 'test clue'
  }
}

function baseAssistantTurn(partial: Partial<AssistantTurn> = {}): AssistantTurn {
  return {
    id: 't1',
    role: 'assistant',
    tone: 'uncertain',
    text: '…',
    candidateCards: [],
    visibleCount: 0,
    rankedTotalCount: 0,
    saneFusionPending: true,
    sanePlaceholderCount: 4,
    allowDismiss: false,
    ...partial
  }
}

beforeEach(() => {
  resetSaneFusionCircuitForTests()
})

afterEach(() => {
  resetSaneFusionCircuitForTests()
})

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

describe('SANE abstain 门 + need_a_clue 写回卡数', () => {
  it('abstain ∧ !protected → 诚实空 0 卡', () => {
    const a0 = a0Result(['a0', 'b', 'c'], 'need_a_clue')
    const empty = applySaneFusionToResult({
      a0Result: a0,
      a1SelectedIds: [],
      abstain: true,
      keywordLeaderProtected: false,
      meta: { status: 'applied' }
    })
    expect(empty.outcome).toBe('no_match')
    expect(empty.topPick).toBeNull()
    expect(empty.alsoPossible).toEqual([])
    expect(empty.totalRankedCount).toBe(0)
    expect(empty.saneFusion?.mode).toBe('abstain_empty')
    expect(rankedMatchesForSaneTurn(empty)).toEqual([])
  })

  it('abstain ∧ protected ∧ need_a_clue → 恰好 1 卡（top1 在 alsoPossible）', () => {
    const a0 = a0Result(['a0', 'b', 'c'], 'need_a_clue')
    const keep = applySaneFusionToResult({
      a0Result: a0,
      a1SelectedIds: ['b'],
      abstain: true,
      keywordLeaderProtected: true,
      meta: { status: 'applied' }
    })
    expect(keep.outcome).toBe('need_a_clue')
    expect(keep.topPick).toBeNull()
    expect(keep.alsoPossible.map(m => m.item.id)).toEqual(['a0'])
    expect(keep.totalRankedCount).toBe(1)
    expect(keep.saneFusion?.mode).toBe('abstain_keep_top1')
    const uiIds = rankedMatchesForSaneTurn(keep).map(m => m.item.id)
    expect(uiIds).toEqual(['a0'])
  })

  it('abstain ∧ protected ∧ top_pick → 恰好 1 卡（topPick）', () => {
    const a0 = a0Result(['a0', 'b', 'c'], 'top_pick')
    const keep = applySaneFusionToResult({
      a0Result: a0,
      a1SelectedIds: [],
      abstain: true,
      keywordLeaderProtected: true,
      meta: { status: 'applied' }
    })
    expect(keep.outcome).toBe('top_pick')
    expect(keep.topPick?.item.id).toBe('a0')
    expect(keep.alsoPossible).toEqual([])
    expect(rankedMatchesForSaneTurn(keep).map(m => m.item.id)).toEqual(['a0'])
  })

  it('fuse ∧ need_a_clue → top1 在 alsoPossible，UI turn 卡数/id/顺序正确', () => {
    const a0 = a0Result(['a0', 'b', 'c', 'd', 'e'], 'need_a_clue')
    const fused = applySaneFusionToResult({
      a0Result: a0,
      a1SelectedIds: ['c', 'e'],
      abstain: false,
      keywordLeaderProtected: false,
      meta: { status: 'applied' }
    })
    expect(fused.outcome).toBe('need_a_clue')
    expect(fused.topPick).toBeNull()
    expect(fused.alsoPossible.map(m => m.item.id)).toEqual(['a0', 'c', 'e', 'b', 'd'])
    const turn = applySaneFusionTurnUpdate(baseAssistantTurn(), fused, (m, rank) =>
      stubCard(m.item.id, rank)
    )
    expect(turn.candidateCards?.map(c => c.id)).toEqual(['a0', 'c', 'e', 'b', 'd'])
    expect(turn.visibleCount).toBe(5)
    expect(turn.sanePlaceholderCount).toBe(0)
    expect(turn.saneFusionPending).toBe(false)
  })

  it('fuse ∧ A0>5：首屏融合后 A0 余量顺延回填，不硬截到 5（FZ-14）', () => {
    const a0 = a0Result(['a0', 'b', 'c', 'd', 'e', 'f', 'g'], 'top_pick')
    const fused = applySaneFusionToResult({
      a0Result: a0,
      a1SelectedIds: ['c', 'e'],
      abstain: false,
      keywordLeaderProtected: false,
      meta: { status: 'applied' }
    })
    expect(fused.saneFusion?.mode).toBe('fuse')
    expect(fused.topPick?.item.id).toBe('a0')
    expect(rankedIdsFromRecallResult(fused)).toEqual(['a0', 'c', 'e', 'b', 'd', 'f', 'g'])
    expect(fused.totalRankedCount).toBe(7)
  })
})

describe('SANE 触发门（弱/空/protected；强不抢 fitContext）', () => {
  it('protected=true 的检索结果仍 trigger', () => {
    const decision = shouldTriggerSane({
      result: a0Result(['a0', 'b']),
      online: true,
      hasCompleter: true,
      skip: false,
      keywordLeaderProtected: true
    })
    expect(decision.trigger).toBe(true)
    expect(decision.reason).toBe('keyword_leader_protected')
  })

  it('强 top_pick 且 !protected → 不触发（留给 fitContext 裁决）', () => {
    const decision = shouldTriggerSane({
      result: a0Result(['a0', 'b']),
      online: true,
      hasCompleter: true,
      skip: false,
      keywordLeaderProtected: false
    })
    expect(decision.trigger).toBe(false)
    expect(decision.reason).toBe('strong_top_pick')
  })

  it('protected 但调用方已按 top1LexicalHits<3 降级 → 不锁门（纠错十九 · S4）', () => {
    // hybrid 在 top1LexicalHits<3 时把 protected 置 false 再入 shouldTriggerSane
    const decision = shouldTriggerSane({
      result: a0Result(['a0', 'b']),
      online: true,
      hasCompleter: true,
      skip: false,
      keywordLeaderProtected: false
    })
    expect(decision.trigger).toBe(false)
    expect(decision.reason).toBe('strong_top_pick')
  })

  it('need_a_clue 弱档触发', () => {
    const decision = shouldTriggerSane({
      result: a0Result(['a0', 'b'], 'need_a_clue'),
      online: true,
      hasCompleter: true,
      skip: false,
      keywordLeaderProtected: false
    })
    expect(decision.trigger).toBe(true)
    expect(decision.reason).toBe('weak_outcome')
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

describe('SANE 失败熔断', () => {
  it('连续失败达阈值后不再触发；成功清零', () => {
    for (let i = 0; i < SANE_CIRCUIT_FAILURE_THRESHOLD; i += 1) {
      recordSaneFusionCircuitFailure(1_000)
    }
    expect(getSaneFusionCircuitState().cooldownUntilMs).toBeGreaterThan(1_000)
    const blocked = shouldTriggerSane({
      result: a0Result(['a0'], 'need_a_clue'),
      online: true,
      hasCompleter: true,
      skip: false,
      nowMs: 1_001
    })
    expect(blocked.trigger).toBe(false)
    expect(blocked.reason).toBe('circuit_open')

    recordSaneFusionCircuitSuccess()
    const ok = shouldTriggerSane({
      result: a0Result(['a0'], 'need_a_clue'),
      online: true,
      hasCompleter: true,
      skip: false,
      nowMs: 1_001
    })
    expect(ok.trigger).toBe(true)
  })
})

describe('SANE 超时回落 + fallbackReason 稳定码', () => {
  it('主动截断 → status=fallback，邻域保持 A0；reason=aborted（非 timeout 失败率）', async () => {
    const a0 = a0Result(['a0', 'b', 'c'], 'need_a_clue')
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
    expect(meta.fallbackReason).toBe('aborted')
    expect(rankedIdsFromRecallResult(result)).toEqual(['a0', 'b', 'c'])
    expect(result.saneFusion?.status).toBe('fallback')
    expect(complete).toHaveBeenCalledWith(
      expect.any(Array),
      expect.objectContaining({
        taskKind: 'sane_synopsis',
        signal: expect.any(AbortSignal)
      })
    )
  })

  it('HostedCompleteError 配额 → 静默回落；error.message 不入 fallbackReason', async () => {
    const a0 = a0Result(['a0'], 'need_a_clue')
    const complete = vi.fn(async () => {
      throw new HostedCompleteError('quota_monthly', 'quota_exceeded with secret detail')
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
    expect(meta.fallbackReason).not.toMatch(/secret/)
    expect(result.topPick).toBeNull()
    expect(result.alsoPossible[0]?.item.id).toBe('a0')
  })

  it('resolveSaneFallbackReason：普通 Error → error 码而非 message', () => {
    expect(resolveSaneFallbackReason(new Error('ECONNRESET weird'))).toBe('error')
    expect(resolveSaneFallbackReason(new HostedCompleteError('network', 'x'))).toBe('network')
  })

  it('resolveSaneFallbackReason：主动截断 probeCause=aborted → aborted', () => {
    expect(
      resolveSaneFallbackReason(
        new HostedCompleteError('timeout', 'sane_fusion_aborted', { probeCause: 'aborted' })
      )
    ).toBe('aborted')
    expect(resolveSaneFallbackReason(new HostedCompleteError('timeout', 'real'))).toBe('timeout')
  })
})

describe('SANE 空池不误标 abstain', () => {
  it('空池 → fallback empty_pool，outcome 保持 no_match', async () => {
    const empty: RecallResult = {
      outcome: 'no_match',
      topPick: null,
      alsoPossible: [],
      totalRankedCount: 0,
      clue: 'clue',
      emptyKind: 'unconstrained',
      saneFusion: { status: 'pending' }
    }
    const complete = vi.fn(async () => '{"selectedIds":[],"abstain":true}')
    const { result, meta } = await runSaneFusionFill({
      a0Result: empty,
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
    expect(complete).not.toHaveBeenCalled()
    expect(meta.status).toBe('fallback')
    expect(meta.fallbackReason).toBe('empty_pool')
    expect(meta.abstain).toBe(false)
    expect(result.outcome).toBe('no_match')
    expect(result.saneFusion?.mode).toBe('a0_only')
  })
})

describe('SANE 双池候选 ≤50', () => {
  it('resolveSaneCandidatePool 截到 50；可注入宽池', () => {
    const ids = Array.from({ length: 60 }, (_, i) => `id-${i}`)
    const a0 = a0Result(ids.slice(0, 5), 'need_a_clue')
    const wide = ids.map((id, i) => match(id, 100 - i))
    const pool = resolveSaneCandidatePool(a0, wide)
    expect(pool).toHaveLength(SANE_CANDIDATE_POOL_LIMIT)
    expect(pool[0]?.item.id).toBe('id-0')
    expect(pool[49]?.item.id).toBe('id-49')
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
  it('pending 固定 5 槽；完成后不留灰块', () => {
    const pending = planSaneResultSlots({ rankedCount: 1, pending: true })
    const filled = planSaneResultSlots({ rankedCount: 5, pending: false })
    const partial = planSaneResultSlots({ rankedCount: 2, pending: false })
    expect(pending.totalSlots).toBe(5)
    expect(pending.placeholderSlots).toBe(4)
    expect(filled.placeholderSlots).toBe(0)
    expect(partial.placeholderSlots).toBe(0)
    expect(partial.filledSlots).toBe(2)
  })
})

describe('SANE UI 补位守卫', () => {
  it('finish 清进度 id 后，同 guard 仍接受；新一轮 guard 丢弃过期', () => {
    expect(shouldAcceptSaneFusionUpdate('req-1', 'req-1')).toBe(true)
    expect(shouldAcceptSaneFusionUpdate(null, 'req-1')).toBe(false)
    expect(shouldAcceptSaneFusionUpdate('req-2', 'req-1')).toBe(false)
  })

  it('A0 先渲染 → finish 进度后 A1 推送仍更新 top2-5（守卫独立）', () => {
    const a0 = a0Result(['a0', 'b'], 'need_a_clue')
    const fused = applySaneFusionToResult({
      a0Result: a0,
      a1SelectedIds: ['x', 'y', 'z'],
      abstain: false,
      keywordLeaderProtected: false,
      candidatePool: [match('a0', 10), match('b', 9), match('x', 8), match('y', 7), match('z', 6)],
      meta: { status: 'applied' }
    })
    // 模拟进度已 finish（progressRequestId=null），守卫仍为 req-a0
    expect(shouldAcceptSaneFusionUpdate('req-a0', 'req-a0')).toBe(true)
    const turn = applySaneFusionTurnUpdate(
      baseAssistantTurn({
        candidateCards: [stubCard('a0', 0), stubCard('b', 1)],
        visibleCount: 2,
        sanePlaceholderCount: 3
      }),
      fused,
      (m, rank) => stubCard(m.item.id, rank)
    )
    expect(turn.candidateCards?.map(c => c.id)).toEqual(['a0', 'x', 'y', 'z', 'b'])
    expect(turn.sanePlaceholderCount).toBe(0)
  })
})

describe('SANE prepare + complete 端到端', () => {
  it('离线 → 不触发，fallback', () => {
    const prepared = prepareSanePendingResult({
      a0Result: a0Result(['a0'], 'need_a_clue'),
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

  it('成功选序 → 融合且 top1 不变；synopsis 不含分数字段；埋点无 clue', async () => {
    const a0 = a0Result(['a0', 'b', 'c', 'd', 'e'], 'need_a_clue')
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
    expect(meta.triggerReason).toBeTruthy()
    expect(typeof meta.a1SelectedCount).toBe('number')
    expect(meta.a1SelectedCount).toBeGreaterThan(0)
    expect(meta).not.toHaveProperty('clue')
    expect(rankedIdsFromRecallResult(result)[0]).toBe('a0')
    expect(complete).toHaveBeenCalledWith(
      expect.any(Array),
      expect.objectContaining({ taskKind: 'sane_synopsis' })
    )
  })
})
