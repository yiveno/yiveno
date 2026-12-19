/**
 * nlu:try 槽位投影：bridgeTerms 与 contentTerms 同形态；空集显式 `[]`。
 */
import { describe, expect, it } from 'vitest'

import type { ParsedRecallClue } from '../src/core/recall/parse-recall-clue-types'
import { formatParsedSlots } from './nlu-try-report'

function baseParsed(overrides: Partial<ParsedRecallClue> = {}): ParsedRecallClue {
  return {
    raw: '找个讲数学的视频看看',
    contentTerms: ['数学'],
    confidence: 'medium',
    ...overrides
  }
}

describe('formatParsedSlots · bridgeTerms 投影', () => {
  it('有 bridgeTerms 时出现在格式化输出', () => {
    const view = formatParsedSlots(
      baseParsed({
        bridgeTerms: ['线性代数', '代数', 'algebra']
      })
    )
    expect(view).toHaveProperty('bridgeTerms')
    expect(view.bridgeTerms).toEqual(['线性代数', '代数', 'algebra'])
    expect(view.contentTerms).toEqual(['数学'])
  })

  it('缺省 / 空 bridgeTerms → 显式空数组且不崩', () => {
    const omitted = formatParsedSlots(baseParsed())
    expect(omitted.bridgeTerms).toEqual([])
    expect(Object.keys(omitted)).toContain('bridgeTerms')

    const empty = formatParsedSlots(baseParsed({ bridgeTerms: [] }))
    expect(empty.bridgeTerms).toEqual([])
    expect(() => JSON.stringify(empty)).not.toThrow()
  })
})
