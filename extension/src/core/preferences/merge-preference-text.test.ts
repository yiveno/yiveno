import { describe, expect, it } from 'vitest'

import { mergePreferenceTextParts } from '@/core/preferences/merge-preference-text'
import { USER_PREFERENCE_TEXT_MAX } from '@/core/preferences/user-preference'

describe('mergePreferenceTextParts', () => {
  it('空行拼接两段', () => {
    expect(mergePreferenceTextParts(['alpha', 'beta'])).toBe('alpha\n\nbeta')
  })

  it('去完全包含：短段被长段包含则丢短段', () => {
    expect(mergePreferenceTextParts(['hello', 'hello world'])).toBe('hello world')
    expect(mergePreferenceTextParts(['hello world', 'hello'])).toBe('hello world')
  })

  it('完全相同重复段只保留一段', () => {
    expect(mergePreferenceTextParts(['same text', 'same text'])).toBe('same text')
  })

  it('超上限抛错不截断', () => {
    const a = 'x'.repeat(USER_PREFERENCE_TEXT_MAX - 10)
    const b = 'y'.repeat(20)
    expect(() => mergePreferenceTextParts([a, b])).toThrow('PREFERENCE_TEXT_TOO_LONG')
  })
})
