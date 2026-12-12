import { describe, expect, it } from 'vitest'

import { isWebsiteAccountMismatch } from './website-account-mismatch'

describe('isWebsiteAccountMismatch（两态）', () => {
  it('真实异账号 → 报不一致', () => {
    expect(
      isWebsiteAccountMismatch({
        extensionSignedIn: true,
        extensionAccountId: 'ext-user-a',
        websiteUserId: 'web-user-b'
      })
    ).toBe(true)
  })

  it('同账号 → 无不一致提示', () => {
    expect(
      isWebsiteAccountMismatch({
        extensionSignedIn: true,
        extensionAccountId: 'same-user',
        websiteUserId: 'same-user'
      })
    ).toBe(false)
  })

  it('官网未登录 / 扩展未登录 → 无提示', () => {
    expect(
      isWebsiteAccountMismatch({
        extensionSignedIn: true,
        extensionAccountId: 'ext',
        websiteUserId: null
      })
    ).toBe(false)
    expect(
      isWebsiteAccountMismatch({
        extensionSignedIn: false,
        extensionAccountId: 'ext',
        websiteUserId: 'web'
      })
    ).toBe(false)
  })
})
