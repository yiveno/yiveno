import { describe, expect, it } from 'vitest'

import type { TranslateFn } from '@/core/i18n/translate'
import {
  synthesizeEchoContentTermExcludeClue,
  synthesizeEchoObjectTypeReplaceClue,
  synthesizeEchoTimeReplaceClue
} from '@/core/recall/synthesize-echo-correction-clue'

const enTranslate: TranslateFn = (key, substitutions) => {
  const term = Array.isArray(substitutions) ? substitutions[0] : substitutions
  if (key === 'recall_echo_exclude_clue') {
    return `not the ${term ?? ''}`
  }
  return key
}

describe('synthesizeEchoCorrectionClue', () => {
  it('时间 Replace 用短英文 surface', () => {
    expect(synthesizeEchoTimeReplaceClue('yesterday')).toBe('yesterday')
    expect(synthesizeEchoTimeReplaceClue('recent')).toBe('recently')
    expect(synthesizeEchoTimeReplaceClue('a_while_ago')).toBe('a while ago')
  })

  it('类型 Replace 用 canonical surface', () => {
    expect(synthesizeEchoObjectTypeReplaceClue('article')).toBe('article')
    expect(synthesizeEchoObjectTypeReplaceClue('video')).toBe('video')
  })

  it('内容词 Exclude 经 i18n 写成 not the …', () => {
    expect(synthesizeEchoContentTermExcludeClue('retention', enTranslate)).toBe('not the retention')
    expect(synthesizeEchoContentTermExcludeClue('  ', enTranslate)).toBe('')
  })
})
