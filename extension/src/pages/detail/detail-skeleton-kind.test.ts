import { describe, expect, it } from 'vitest'

import { readDetailSkeletonKindFromLocation } from '@/pages/detail/detail-skeleton-kind'

describe('readDetailSkeletonKindFromLocation', () => {
  it('type=bookmark → bookmark；excerpt/text_excerpt/缺省 → excerpt', () => {
    expect(readDetailSkeletonKindFromLocation('?id=a&type=bookmark')).toBe('bookmark')
    expect(readDetailSkeletonKindFromLocation('?type=excerpt&id=a')).toBe('excerpt')
    expect(readDetailSkeletonKindFromLocation('?type=text_excerpt')).toBe('excerpt')
    expect(readDetailSkeletonKindFromLocation('?id=only')).toBe('excerpt')
    expect(readDetailSkeletonKindFromLocation('')).toBe('excerpt')
  })
})
