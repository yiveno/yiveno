import { describe, expect, it } from 'vitest'

import { shouldClearExcerptListLoading } from './library-excerpt-list-loading'

describe('library-excerpt-list-loading token 守卫', () => {
  it('仅当前 token 匹配时清除 loading', () => {
    expect(shouldClearExcerptListLoading(3, 3)).toBe(true)
    expect(shouldClearExcerptListLoading(2, 3)).toBe(false)
    expect(shouldClearExcerptListLoading(4, 3)).toBe(false)
  })
})
