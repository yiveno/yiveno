/**
 * 画像推断词质量门槛。
 */
import { describe, expect, it } from 'vitest'

import { isLowSignalPortraitInferenceTerm } from '@/core/portrait/portrait-inference-term-quality'

describe('isLowSignalPortraitInferenceTerm', () => {
  it('account/admin/ai 类通用词过噪', () => {
    expect(isLowSignalPortraitInferenceTerm('account')).toBe(true)
    expect(isLowSignalPortraitInferenceTerm('Admin')).toBe(true)
    expect(isLowSignalPortraitInferenceTerm('ai')).toBe(true)
    expect(isLowSignalPortraitInferenceTerm('AI')).toBe(true)
  })

  it('有区分度主题词通过', () => {
    expect(isLowSignalPortraitInferenceTerm('vector')).toBe(false)
    expect(isLowSignalPortraitInferenceTerm('rag')).toBe(false)
    expect(isLowSignalPortraitInferenceTerm('embeddings')).toBe(false)
  })

  it('功能词与 Recall 泛词过噪', () => {
    expect(isLowSignalPortraitInferenceTerm('contact')).toBe(true)
    expect(isLowSignalPortraitInferenceTerm('subscribe')).toBe(true)
    expect(isLowSignalPortraitInferenceTerm('review')).toBe(true)
    expect(isLowSignalPortraitInferenceTerm('thing')).toBe(true)
  })
})
