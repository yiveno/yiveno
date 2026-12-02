import { describe, expect, it } from 'vitest'

import { parseGetBookmarkVaultTreePayload } from '@/core/messaging/import-messages'

describe('parseGetBookmarkVaultTreePayload', () => {
  it('undefined 视为空 payload', () => {
    expect(parseGetBookmarkVaultTreePayload(undefined)).toEqual({})
  })

  it('解析 clientHash', () => {
    expect(parseGetBookmarkVaultTreePayload({ clientHash: 'abc' })).toEqual({
      clientHash: 'abc'
    })
  })

  it('非法 shape 抛错', () => {
    expect(() => parseGetBookmarkVaultTreePayload({ clientHash: 1 })).toThrow()
    expect(() => parseGetBookmarkVaultTreePayload({ extra: 'x' })).toThrow()
  })
})
