/**
 * 优化表达输入上限与 maxTokens 缩放。
 */
import { describe, expect, it } from 'vitest'

import {
  PREFERENCE_OPTIMIZE_TEXT_MAX,
  resolvePreferenceOptimizeMaxTokens
} from '@/core/preferences/preference-optimize-limit'
import { USER_PREFERENCE_TEXT_MAX } from '@/core/preferences/user-preference'

describe('preference optimize limit', () => {
  it('可优化上限低于 canonical 且为 3500', () => {
    expect(PREFERENCE_OPTIMIZE_TEXT_MAX).toBe(3500)
    expect(PREFERENCE_OPTIMIZE_TEXT_MAX).toBeLessThan(USER_PREFERENCE_TEXT_MAX)
  })

  it('maxTokens 按输入长度缩放并钳到 [400, 1024]', () => {
    expect(resolvePreferenceOptimizeMaxTokens(0)).toBe(400)
    expect(resolvePreferenceOptimizeMaxTokens(100)).toBe(400)
    expect(resolvePreferenceOptimizeMaxTokens(1200)).toBe(600)
    expect(resolvePreferenceOptimizeMaxTokens(PREFERENCE_OPTIMIZE_TEXT_MAX)).toBe(1024)
    expect(resolvePreferenceOptimizeMaxTokens(USER_PREFERENCE_TEXT_MAX)).toBe(1024)
  })

  it('近 20000 字超过可优化上限（须触发前拒，非调用后 schema 失败）', () => {
    expect(19_000 > PREFERENCE_OPTIMIZE_TEXT_MAX).toBe(true)
    expect(USER_PREFERENCE_TEXT_MAX > PREFERENCE_OPTIMIZE_TEXT_MAX).toBe(true)
  })
})
