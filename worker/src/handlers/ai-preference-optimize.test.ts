/**
 * 偏好改写：输入上限与 maxTokens 缩放（与扩展 PREFERENCE_OPTIMIZE_TEXT_MAX 对齐）。
 */
import { describe, expect, test } from 'bun:test'

import { resolvePreferenceOptimizeMaxTokens } from './ai-preference-optimize'

describe('resolvePreferenceOptimizeMaxTokens', () => {
  test('按输入长度缩放并钳到 [400, 1024]', () => {
    expect(resolvePreferenceOptimizeMaxTokens(0)).toBe(400)
    expect(resolvePreferenceOptimizeMaxTokens(100)).toBe(400)
    expect(resolvePreferenceOptimizeMaxTokens(1200)).toBe(600)
    expect(resolvePreferenceOptimizeMaxTokens(3500)).toBe(1024)
    expect(resolvePreferenceOptimizeMaxTokens(20_000)).toBe(1024)
  })
})
