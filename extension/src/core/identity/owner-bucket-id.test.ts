import { describe, expect, it } from 'vitest'

import { normalizeOwnerBucketId } from '@/core/identity/owner-bucket-id'

const UUID = '22222222-2222-4222-8222-222222222222'
const SHA = 'a'.repeat(64)

describe('normalizeOwnerBucketId', () => {
  it('合法 UUID 原样', () => {
    expect(normalizeOwnerBucketId(UUID)).toBe(UUID)
  })

  it('复合主键只取首段 UUID', () => {
    expect(normalizeOwnerBucketId(`${UUID}\0${SHA}`)).toBe(UUID)
  })

  it('非 UUID 返回 null', () => {
    expect(normalizeOwnerBucketId('not-a-bucket')).toBeNull()
    expect(normalizeOwnerBucketId(`${SHA}`)).toBeNull()
  })
})
