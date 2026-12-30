import { describe, expect, it } from 'vitest'

import {
  applyDialogCorrectionToConditions,
  applyRulesDialogCorrection,
  buildRecallDialogPriorSummary,
  clueHasDialogCorrectionSurface,
  extractChineseCorrectionSlots,
  hasDialogCorrectionSignal,
  hashRecallDialogPriorSummary
} from '@/core/recall/dialog-correction'
import { isClearTopicSwitch, mergeRecallDialogTurn } from '@/core/recall/merge-recall-dialog-turn'
import { parseRecallClue } from '@/core/recall/parse-recall-clue'
import { buildLlmParseCacheKey } from '@/core/recall/understand/llm-parse-cache'
import { buildLlmParseClueMessages } from '@/core/recall/understand/build-llm-parse-prompt'

const NOW_MS = Date.parse('2026-07-25T12:00:00.000Z')

describe('dialog-correction · prior 摘要与句式', () => {
  it('prior 摘要形态：content/object/time/exclude 槽', () => {
    const prior = parseRecallClue('前天看的 React 文章', { nowMs: NOW_MS })
    const summary = buildRecallDialogPriorSummary(prior)
    expect(summary).not.toBeNull()
    expect(summary!.contentTerms.map(t => t.toLowerCase())).toEqual(
      expect.arrayContaining(['react'])
    )
    expect(summary!.objectTypes).toEqual(expect.arrayContaining(['article']))
    expect(typeof summary!.timeLabel === 'string' || summary!.timeLabel === null).toBe(true)
    expect(Array.isArray(summary!.excludeContentTerms)).toBe(true)
    expect(Array.isArray(summary!.excludeObjectTypes)).toBe(true)
  })

  it('prior 哈希：不同约束不同；空 → none', () => {
    const a = buildRecallDialogPriorSummary(
      parseRecallClue('前天看的 React 文章', { nowMs: NOW_MS })
    )
    const b = buildRecallDialogPriorSummary(parseRecallClue('Vue 教程', { nowMs: NOW_MS }))
    expect(hashRecallDialogPriorSummary(null)).toBe('none')
    expect(hashRecallDialogPriorSummary(a)).not.toBe(hashRecallDialogPriorSummary(b))
  })

  it('纠正句式表面覆盖', () => {
    expect(clueHasDialogCorrectionSurface('不对记错了是Vue')).toBe(true)
    expect(clueHasDialogCorrectionSurface('不是React是Vue')).toBe(true)
    expect(clueHasDialogCorrectionSurface('说岔了其实是Vue')).toBe(true)
    expect(clueHasDialogCorrectionSurface('找 React 文章')).toBe(false)
  })

  it('不是X是Y 抽取', () => {
    const slots = extractChineseCorrectionSlots('不是React是Vue')
    expect(slots.mode).toBe('not_x_is_y')
    expect(slots.excludeContentTerms.map(t => t.toLowerCase())).toEqual(
      expect.arrayContaining(['react'])
    )
    expect(slots.contentTerms.map(t => t.toLowerCase())).toEqual(expect.arrayContaining(['vue']))
  })
})

describe('dialog-correction · 多轮纠正链', () => {
  it('前天看的React文章 → 不对记错了是Vue：正词含 Vue 不含 React，React 在 exclude，旧条件 inactive', () => {
    const turn1 = parseRecallClue('前天看的 React 文章', { nowMs: NOW_MS })
    const turn1Merge = mergeRecallDialogTurn({
      accumulated: null,
      currentParsed: turn1,
      priorUserUtterances: [],
      currentUtterance: '前天看的 React 文章',
      nowMs: NOW_MS
    })
    expect(turn1Merge.merged.contentTerms.map(t => t.toLowerCase())).toEqual(
      expect.arrayContaining(['react'])
    )

    const turn2Raw = applyRulesDialogCorrection(
      '不对记错了是Vue',
      parseRecallClue('不对记错了是Vue', { nowMs: NOW_MS }),
      turn1Merge.merged
    )
    expect(hasDialogCorrectionSignal(turn1Merge.merged, turn2Raw, '不对记错了是Vue')).toBe(true)
    expect(isClearTopicSwitch(turn1Merge.merged, turn2Raw, '不对记错了是Vue')).toBe(false)

    const turn2Merge = mergeRecallDialogTurn({
      accumulated: turn1Merge.merged,
      currentParsed: turn2Raw,
      priorUserUtterances: ['前天看的 React 文章'],
      currentUtterance: '不对记错了是Vue',
      priorConditions: turn1Merge.conditions,
      nowMs: NOW_MS
    })

    expect(turn2Merge.topicSwitched).toBeUndefined()
    const content = turn2Merge.merged.contentTerms.map(t => t.toLowerCase())
    expect(content).toEqual(expect.arrayContaining(['vue']))
    expect(content).not.toContain('react')
    expect((turn2Merge.merged.excludeContentTerms ?? []).map(t => t.toLowerCase())).toEqual(
      expect.arrayContaining(['react'])
    )

    const reactCondition = turn2Merge.conditions.find(
      row => row.slot === 'contentTerm' && row.value.toLowerCase() === 'react'
    )
    expect(reactCondition).toBeDefined()
    expect(reactCondition!.active).toBe(false)

    const vueCondition = turn2Merge.conditions.find(
      row => row.slot === 'contentTerm' && row.value.toLowerCase() === 'vue'
    )
    expect(vueCondition).toBeDefined()
    expect(vueCondition!.source).toBe('correction')
    expect(vueCondition!.active).toBe(true)
  })

  it('对偶：真换题零重叠仍 topicSwitch', () => {
    const turn1 = parseRecallClue('poem about Li Bai', { nowMs: NOW_MS })
    const turn2 = parseRecallClue('deploy checklist docs', { nowMs: NOW_MS })
    expect(isClearTopicSwitch(turn1, turn2)).toBe(true)
    const result = mergeRecallDialogTurn({
      accumulated: turn1,
      currentParsed: turn2,
      priorUserUtterances: ['poem about Li Bai'],
      currentUtterance: 'deploy checklist docs',
      nowMs: NOW_MS
    })
    expect(result.topicSwitched).toBe(true)
  })

  it('缓存键：prior 不同不串', () => {
    const priorA = buildRecallDialogPriorSummary(
      parseRecallClue('前天看的 React 文章', { nowMs: NOW_MS })
    )
    const priorB = buildRecallDialogPriorSummary(parseRecallClue('Vue 教程', { nowMs: NOW_MS }))
    const hashA = hashRecallDialogPriorSummary(priorA)
    const hashB = hashRecallDialogPriorSummary(priorB)
    const keyA = buildLlmParseCacheKey('不对记错了是Vue', 'v1', 'zh', hashA)
    const keyB = buildLlmParseCacheKey('不对记错了是Vue', 'v1', 'zh', hashB)
    expect(keyA).not.toBe(keyB)
  })

  it('LLM prompt：有 prior 时注入纠正契约；首轮无 prior 块', () => {
    const prior = buildRecallDialogPriorSummary(
      parseRecallClue('前天看的 React 文章', { nowMs: NOW_MS })
    )
    const withPrior = buildLlmParseClueMessages('不对记错了是Vue', {
      replyLanguage: 'zh',
      priorSummary: prior
    })
    const userWith = withPrior.find(m => m.role === 'user')?.content ?? ''
    expect(userWith).toContain('Prior session constraints')
    expect(userWith).toContain('不是X是Y')
    expect(userWith).toContain('excludeContentTerms')

    const firstTurn = buildLlmParseClueMessages('前天看的 React 文章', { replyLanguage: 'zh' })
    const userFirst = firstTurn.find(m => m.role === 'user')?.content ?? ''
    expect(userFirst).not.toContain('Prior session constraints')
  })

  it('applyDialogCorrectionToConditions：旧值 inactive + 新值 correction', () => {
    const prior = parseRecallClue('React 文章', { nowMs: NOW_MS })
    const current = applyRulesDialogCorrection(
      '不是React是Vue',
      parseRecallClue('不是React是Vue', { nowMs: NOW_MS }),
      prior
    )
    const seed = [
      {
        slot: 'contentTerm' as const,
        value: 'react',
        credibility: 0.5,
        source: 'statement' as const,
        certainty: 'neutral' as const,
        lastMentionedTurn: 0,
        effectiveAtMs: NOW_MS,
        active: true
      },
      {
        slot: 'contentTerm' as const,
        value: 'vue',
        credibility: 0.5,
        source: 'statement' as const,
        certainty: 'neutral' as const,
        lastMentionedTurn: 1,
        effectiveAtMs: NOW_MS,
        active: true
      }
    ]
    const next = applyDialogCorrectionToConditions({
      conditions: seed,
      prior,
      current,
      turnIndex: 1,
      nowMs: NOW_MS
    })
    expect(next.find(r => r.value === 'react')?.active).toBe(false)
    expect(next.find(r => r.value === 'vue')?.source).toBe('correction')
  })
})
