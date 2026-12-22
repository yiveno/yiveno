/**
 * 条件 LLM 裁决：触发 / 弃答 / 强档零调用 / vague 保留 / 超时 fail-open / 合并线索 / 离线。
 */

import { describe, expect, it, vi } from 'vitest'

import { completeConditionalLlmAdjudicate } from '@/core/recall/adjudicate/complete-llm-adjudicate'
import { shouldTriggerLlmAdjudicate } from '@/core/recall/adjudicate/should-trigger-llm-adjudicate'
import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'
import type { LlmChatCompleter } from '@/core/recall/understand/parse-recall-clue-with-llm'

const OWNER = '00000000-0000-4000-8000-000000000001'
const PROFILE = '00000000-0000-4000-8000-000000000002'

function bookmark(title: string, url: string, note?: string): RecallMatch {
  return {
    item: createBookmarkMemoryItem({
      ownerId: OWNER,
      sourceLocalProfileId: PROFILE,
      payload: { title, url, domain: new URL(url).hostname },
      ...(note ? { clues: { note } } : {})
    }),
    score: 12,
    matchedFields: ['title']
  }
}

function baseResult(
  overrides: Partial<RecallResult> & { topPick?: RecallMatch | null; alsoPossible?: RecallMatch[] }
): RecallResult {
  const topPick = overrides.topPick === undefined ? null : overrides.topPick
  const alsoPossible = overrides.alsoPossible ?? []
  return {
    outcome: overrides.outcome ?? 'need_a_clue',
    topPick,
    alsoPossible,
    totalRankedCount: (topPick ? 1 : 0) + alsoPossible.length,
    clue: overrides.clue ?? 'test clue',
    ...overrides
  }
}

describe('shouldTriggerLlmAdjudicate', () => {
  it('强档 top_pick + Top1 词面≥3 → 不触发', () => {
    const hit = bookmark(
      'JavaScript modern tutorial checklist release notes',
      'https://example.com/js-tutorial'
    )
    hit.score = 40
    const decision = shouldTriggerLlmAdjudicate({
      result: baseResult({
        outcome: 'top_pick',
        topPick: hit,
        alsoPossible: [],
        clue: 'javascript modern tutorial'
      }),
      query: 'javascript modern tutorial'
    })
    expect(decision.trigger).toBe(false)
    expect(decision.top1LexicalHits).toBeGreaterThanOrEqual(3)
  })

  it('弱档 need_a_clue → 触发', () => {
    const weak = bookmark('Neural pressure review mood anxiety', 'https://example.com/neuro')
    weak.score = 4
    const decision = shouldTriggerLlmAdjudicate({
      result: baseResult({
        outcome: 'need_a_clue',
        topPick: null,
        alsoPossible: [weak],
        clue: 'songs to calm my mood'
      }),
      query: 'songs to calm my mood'
    })
    expect(decision.trigger).toBe(true)
    expect(decision.fitMode).toBe(false)
  })

  it('fitContext 非空 → 即使强档也触发契合模式', () => {
    const hit = bookmark(
      'JavaScript modern tutorial checklist release notes',
      'https://example.com/js-tutorial'
    )
    hit.score = 40
    const decision = shouldTriggerLlmAdjudicate({
      result: baseResult({
        outcome: 'top_pick',
        topPick: hit,
        alsoPossible: [],
        clue: 'javascript modern tutorial'
      }),
      query: 'javascript modern tutorial',
      fitContext: ['bad mood', 'comforting']
    })
    expect(decision.trigger).toBe(true)
    expect(decision.fitMode).toBe(true)
    expect(decision.reason).toBe('fit_context')
  })
})

describe('completeConditionalLlmAdjudicate', () => {
  it('缓解心情的歌类硬负在弱档被裁决弃答 → low_relevance_abstain', async () => {
    const hardNeg = bookmark(
      'Clinical review of neural pressure and anxiety pathways',
      'https://example.com/neural-pressure',
      'mood related clinical notes'
    )
    const complete = vi.fn<LlmChatCompleter>(async () =>
      JSON.stringify({
        verdict: 'none',
        candidates: [
          {
            id: hardNeg.item.id,
            judgment: 'unrelated',
            reason: 'Clinical neural-pressure review vs calming playlist songs.'
          }
        ]
      })
    )

    const { result, meta } = await completeConditionalLlmAdjudicate({
      result: baseResult({
        outcome: 'need_a_clue',
        alsoPossible: [hardNeg],
        clue: 'songs that calm my mood'
      }),
      query: 'songs that calm my mood',
      complete,
      online: true,
      skip: false
    })

    expect(meta.called).toBe(true)
    expect(complete).toHaveBeenCalledTimes(1)
    expect(result.outcome).toBe('no_match')
    expect(result.emptyKind).toBe('low_relevance_abstain')
    expect(result.relatedGuess).toBeNull()
    expect(result.rerankStatus).toBe('llm_adjudicate_ok')
  })

  it('exact 强命中不触发 → 零新增调用', async () => {
    const hit = bookmark(
      'Deploy release checklist for modern JavaScript tutorial',
      'https://example.com/release-checklist'
    )
    hit.score = 42
    const complete = vi.fn<LlmChatCompleter>(async () => {
      throw new Error('should not be called')
    })

    const { result, meta } = await completeConditionalLlmAdjudicate({
      result: baseResult({
        outcome: 'top_pick',
        topPick: hit,
        alsoPossible: [],
        clue: 'modern javascript release checklist'
      }),
      query: 'modern javascript release checklist',
      complete,
      online: true,
      skip: false
    })

    expect(meta.triggered).toBe(false)
    expect(meta.called).toBe(false)
    expect(complete).not.toHaveBeenCalled()
    expect(result.outcome).toBe('top_pick')
    expect(result.rerankStatus).toBe('llm_adjudicate_skipped')
  })

  it('vague 线索弱呈现 → weak_only 不误弃', async () => {
    const a = bookmark('Useful deployment notes I saved', 'https://example.com/useful-a')
    const b = bookmark('Another helpful ops checklist', 'https://example.com/useful-b')
    const complete = vi.fn<LlmChatCompleter>(async () =>
      JSON.stringify({
        verdict: 'weak_only',
        candidates: [
          { id: a.item.id, judgment: 'weak', reason: 'Touches the same ops/deploy domain.' },
          { id: b.item.id, judgment: 'weak', reason: 'Also ops-related; cannot rule out.' }
        ]
      })
    )

    const { result, meta } = await completeConditionalLlmAdjudicate({
      result: baseResult({
        outcome: 'need_a_clue',
        alsoPossible: [a, b],
        clue: 'that useful thing I saved before'
      }),
      query: 'that useful thing I saved before',
      complete,
      online: true,
      skip: false
    })

    expect(meta.called).toBe(true)
    expect(result.outcome).toBe('need_a_clue')
    expect(result.emptyKind).toBeUndefined()
    expect(result.alsoPossible).toHaveLength(2)
    expect(result.rerankStatus).toBe('llm_adjudicate_ok')
  })

  it('超时降级 fail-open 且归因诚实', async () => {
    const weak = bookmark('Anxiety mood playlist songs', 'https://example.com/playlist')
    const complete = vi.fn<LlmChatCompleter>(
      () =>
        new Promise(resolve => {
          setTimeout(() => resolve('{"verdict":"none","candidates":[]}'), 80)
        })
    )

    const prior = baseResult({
      outcome: 'need_a_clue',
      alsoPossible: [weak],
      clue: 'calming songs'
    })
    const { result, meta } = await completeConditionalLlmAdjudicate({
      result: prior,
      query: 'calming songs',
      complete,
      online: true,
      skip: false,
      timeoutMs: 20
    })

    expect(meta.called).toBe(true)
    expect(result.rerankStatus).toBe('llm_adjudicate_timeout')
    expect(result.outcome).toBe('need_a_clue')
    expect(result.alsoPossible).toHaveLength(1)
    expect(result.alsoPossible[0]?.item.id).toBe(weak.item.id)
  })

  it('超时传 AbortSignal：到期真 abort，complete 收到 aborted', async () => {
    const weak = bookmark('Anxiety mood playlist songs', 'https://example.com/playlist')
    let seenSignal: AbortSignal | undefined
    const complete = vi.fn<LlmChatCompleter>(async (_messages, options) => {
      seenSignal = options.signal
      await new Promise<never>((_resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error('should have been aborted'))
        }, 5_000)
        options.signal?.addEventListener(
          'abort',
          () => {
            clearTimeout(timer)
            reject(new DOMException('Aborted', 'AbortError'))
          },
          { once: true }
        )
      })
      return '{}'
    })

    const { result, meta } = await completeConditionalLlmAdjudicate({
      result: baseResult({
        outcome: 'need_a_clue',
        alsoPossible: [weak],
        clue: 'calming songs'
      }),
      query: 'calming songs',
      complete,
      online: true,
      skip: false,
      timeoutMs: 25
    })

    expect(complete).toHaveBeenCalledTimes(1)
    expect(seenSignal?.aborted).toBe(true)
    expect(meta.called).toBe(true)
    expect(result.rerankStatus).toBe('llm_adjudicate_timeout')
  })

  it('都不是细化轮：裁决 query 吃合并线索而非裸句', async () => {
    const hardNeg = bookmark(
      'Neural pressure clinical review',
      'https://example.com/neural',
      'anxiety mood'
    )
    const complete = vi.fn<LlmChatCompleter>(async (messages, options) => {
      expect(options).toMatchObject({ taskKind: 'llm_adjudicate' })
      expect(options.signal).toBeInstanceOf(AbortSignal)
      const user = messages.find(m => m.role === 'user')?.content ?? ''
      expect(user).toContain('calming playlist songs for anxiety')
      expect(user).not.toContain('"clue":"none of these"')
      return JSON.stringify({
        verdict: 'none',
        candidates: [
          {
            id: hardNeg.item.id,
            judgment: 'unrelated',
            reason: 'Clinical review vs playlist songs.'
          }
        ]
      })
    })

    await completeConditionalLlmAdjudicate({
      result: baseResult({
        outcome: 'need_a_clue',
        alsoPossible: [hardNeg],
        clue: 'none of these'
      }),
      query: 'calming playlist songs for anxiety',
      complete,
      online: true,
      skip: false,
      untrustedDataNonce: 'testnonce01ab'
    })

    expect(complete).toHaveBeenCalledTimes(1)
  })

  it('离线不触发', async () => {
    const weak = bookmark('Anything mood related', 'https://example.com/x')
    const complete = vi.fn<LlmChatCompleter>(async () => {
      throw new Error('offline should not call')
    })

    const { result, meta } = await completeConditionalLlmAdjudicate({
      result: baseResult({
        outcome: 'need_a_clue',
        alsoPossible: [weak],
        clue: 'calming songs'
      }),
      query: 'calming songs',
      complete,
      online: false,
      skip: false
    })

    expect(meta.triggered).toBe(false)
    expect(meta.called).toBe(false)
    expect(complete).not.toHaveBeenCalled()
    expect(result.rerankStatus).toBe('llm_adjudicate_skipped')
  })

  it('skip 豁免（omnibox/纯约束）不调用', async () => {
    const weak = bookmark('Constraint neighborhood item', 'https://example.com/c')
    const complete = vi.fn<LlmChatCompleter>(async () => {
      throw new Error('skip should not call')
    })
    const { meta } = await completeConditionalLlmAdjudicate({
      result: baseResult({ outcome: 'need_a_clue', alsoPossible: [weak] }),
      query: 'recent bookmark',
      complete,
      online: true,
      skip: true
    })
    expect(meta.called).toBe(false)
    expect(complete).not.toHaveBeenCalled()
  })

  it('fitContext + skip 约束豁免 → 仍调用契合重排；冲突降尾不消失', async () => {
    const calm = bookmark('Quiet late-night piano', 'https://example.com/calm', 'gentle')
    const upbeat = bookmark('Party anthem upbeat dance', 'https://example.com/party', 'upbeat')
    const complete = vi.fn<LlmChatCompleter>(async messages => {
      const system = messages.find(m => m.role === 'system')?.content ?? ''
      expect(system).toContain('situational-fit ranker')
      return JSON.stringify({
        orderedIds: [calm.item.id, upbeat.item.id],
        fitVerdict: 'has_fit',
        evidence: [
          { id: calm.item.id, reason: 'Title suggests quiet company.' },
          { id: upbeat.item.id, reason: 'Title is upbeat; demoted.' }
        ]
      })
    })

    const { result, meta } = await completeConditionalLlmAdjudicate({
      result: baseResult({
        outcome: 'top_pick',
        topPick: upbeat,
        alsoPossible: [calm],
        clue: '今天心情很差给我找首歌听'
      }),
      query: '今天心情很差给我找首歌听',
      complete,
      online: true,
      skip: true,
      fitContext: ['bad mood', 'comforting'],
      softAvoidContext: ['upbeat'],
      objectTypes: ['song']
    })

    expect(meta.called).toBe(true)
    expect(meta.fitMode).toBe(true)
    expect(result.rerankStatus).toBe('llm_adjudicate_ok')
    expect(result.fitRerankVerdict).toBe('has_fit')
    expect(result.topPick?.item.id).toBe(calm.item.id)
    expect(result.alsoPossible.map(m => m.item.id)).toContain(upbeat.item.id)
  })

  it('精确查找无 fitContext → 强档零污染不触发', async () => {
    const hit = bookmark(
      'Deploy release checklist for modern JavaScript tutorial',
      'https://example.com/release-checklist'
    )
    hit.score = 42
    const complete = vi.fn<LlmChatCompleter>(async () => {
      throw new Error('exact lookup must not call')
    })
    const { meta } = await completeConditionalLlmAdjudicate({
      result: baseResult({
        outcome: 'top_pick',
        topPick: hit,
        alsoPossible: [],
        clue: 'modern javascript release checklist'
      }),
      query: 'modern javascript release checklist',
      complete,
      online: true,
      skip: false,
      fitContext: []
    })
    expect(meta.triggered).toBe(false)
    expect(complete).not.toHaveBeenCalled()
  })
})
