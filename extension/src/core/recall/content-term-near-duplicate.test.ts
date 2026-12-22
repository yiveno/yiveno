import { describe, expect, it } from 'vitest'

import {
  dropContentTermsNearDuplicateOfExcluded,
  isContentTermNearDuplicate,
  mergeNearDuplicateContentTerms
} from '@/core/recall/content-term-near-duplicate'
import { formatRecallUnderstandingEchoChips } from '@/core/recall/format-recall-understanding-echo'
import { mergeParsedRecallClues } from '@/core/recall/merge-recall-dialog-turn'
import { ParsedRecallClueSchema } from '@/core/recall/parse-recall-clue-types'

const translate = (key: string, substitutions?: string | string[]): string => {
  if (key === 'popup_recall_echo_term') {
    return Array.isArray(substitutions) ? (substitutions[0] ?? '') : (substitutions ?? '')
  }
  return key
}

describe('content-term-near-duplicate · 判定', () => {
  it('CJK 前缀 δ≤1 → 近重复（逻辑/逻辑学）', () => {
    expect(isContentTermNearDuplicate('逻辑', '逻辑学')).toBe(true)
    expect(isContentTermNearDuplicate('晨昏', '晨昏线')).toBe(true)
  })

  it('负例：逻辑学/逻辑学导论 δ=2 → 不合并', () => {
    expect(isContentTermNearDuplicate('逻辑学', '逻辑学导论')).toBe(false)
  })

  it('英文词形 agent/agents → 不做展示合并', () => {
    expect(isContentTermNearDuplicate('agent', 'agents')).toBe(false)
  })
})

describe('mergeNearDuplicateContentTerms', () => {
  it('包含合并保留长者；导论负例并存', () => {
    const { merged, dropped } = mergeNearDuplicateContentTerms([
      '逻辑',
      '逻辑学',
      '逻辑学导论',
      '逻辑'
    ])
    expect(merged).toEqual(['逻辑学', '逻辑学导论'])
    expect(dropped).toEqual(['逻辑'])
  })
})

describe('近重复 · 展示与排除', () => {
  it('理解行只出长者 chip', () => {
    const chips = formatRecallUnderstandingEchoChips(
      {
        objectTypes: [],
        contentTerms: ['逻辑', '逻辑学'],
        behaviorHints: [],
        noteHint: false
      },
      translate
    )
    expect(chips.map(chip => chip.contentTerm)).toEqual(['逻辑学'])
  })

  it('排除长词后短词不得残留为 chip', () => {
    const chips = formatRecallUnderstandingEchoChips(
      {
        objectTypes: [],
        contentTerms: ['逻辑', '逻辑学'],
        behaviorHints: [],
        noteHint: false,
        excludeContentTerms: ['逻辑学']
      },
      translate
    )
    expect(chips.filter(chip => chip.kind === 'content_term')).toEqual([])
  })

  it('merge 排除长词时从正词侧拿掉近重复短词', () => {
    const accumulated = ParsedRecallClueSchema.parse({
      raw: '逻辑学文章',
      contentTerms: ['逻辑', '逻辑学'],
      confidence: 'medium'
    })
    const current = ParsedRecallClueSchema.parse({
      raw: 'not the 逻辑学',
      contentTerms: [],
      excludeContentTerms: ['逻辑学'],
      confidence: 'low'
    })
    const merged = mergeParsedRecallClues(accumulated, current, '逻辑学文章 not the 逻辑学')
    expect(merged.excludeContentTerms).toEqual(['逻辑学'])
    expect(merged.contentTerms).not.toContain('逻辑')
    expect(merged.contentTerms).not.toContain('逻辑学')
  })

  it('dropContentTermsNearDuplicateOfExcluded 吞短留他词', () => {
    expect(
      dropContentTermsNearDuplicateOfExcluded(['逻辑', '晨昏线', '逻辑学'], ['逻辑学'])
    ).toEqual(['晨昏线'])
  })
})
