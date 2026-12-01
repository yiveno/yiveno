import { describe, expect, it } from 'vitest'

import { decideFromExtensionAuthPhase } from './from-extension-auth-phase'

const extId = 'abcdefghijklmnopqrstuvwxyz'
const userA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const userB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

describe('decideFromExtensionAuthPhase', () => {
  it('缺 extensionId → error', () => {
    expect(
      decideFromExtensionAuthPhase({
        extensionId: '',
        extensionSignedIn: true,
        extensionUserId: userA,
        websiteUserId: '',
        extensionIsAnonymous: false
      })
    ).toBe('error_missing_extension')
  })

  it('扩展未登录 → error', () => {
    expect(
      decideFromExtensionAuthPhase({
        extensionId: extId,
        extensionSignedIn: false,
        extensionUserId: '',
        websiteUserId: '',
        extensionIsAnonymous: false
      })
    ).toBe('error_extension_unsigned')
  })

  it('同账号 → redirect_same（不铸会话）', () => {
    expect(
      decideFromExtensionAuthPhase({
        extensionId: extId,
        extensionSignedIn: true,
        extensionUserId: userA,
        websiteUserId: userA,
        extensionIsAnonymous: false
      })
    ).toBe('redirect_same')
  })

  it('官网未登录 → auto_sign_in', () => {
    expect(
      decideFromExtensionAuthPhase({
        extensionId: extId,
        extensionSignedIn: true,
        extensionUserId: userA,
        websiteUserId: '',
        extensionIsAnonymous: false
      })
    ).toBe('auto_sign_in')
  })

  it('官网不同账号 → confirm_switch', () => {
    expect(
      decideFromExtensionAuthPhase({
        extensionId: extId,
        extensionSignedIn: true,
        extensionUserId: userA,
        websiteUserId: userB,
        extensionIsAnonymous: false
      })
    ).toBe('confirm_switch')
  })

  it('匿名 + 官网已登录 → connect_anonymous', () => {
    expect(
      decideFromExtensionAuthPhase({
        extensionId: extId,
        extensionSignedIn: true,
        extensionUserId: userA,
        websiteUserId: userB,
        extensionIsAnonymous: true
      })
    ).toBe('connect_anonymous')
  })

  it('匿名 + 官网未登录 → login_for_connect', () => {
    expect(
      decideFromExtensionAuthPhase({
        extensionId: extId,
        extensionSignedIn: true,
        extensionUserId: userA,
        websiteUserId: '',
        extensionIsAnonymous: true
      })
    ).toBe('login_for_connect')
  })

  it('匿名 + 官网同 userId 仍走匿名分支（不 redirect_same）', () => {
    expect(
      decideFromExtensionAuthPhase({
        extensionId: extId,
        extensionSignedIn: true,
        extensionUserId: userA,
        websiteUserId: userA,
        extensionIsAnonymous: true
      })
    ).toBe('connect_anonymous')
  })

  it('真实异账号仍 confirm_switch', () => {
    expect(
      decideFromExtensionAuthPhase({
        extensionId: extId,
        extensionSignedIn: true,
        extensionUserId: userA,
        websiteUserId: userB,
        extensionIsAnonymous: false
      })
    ).toBe('confirm_switch')
  })

  it('真实账号官网未登录仍 auto_sign_in', () => {
    expect(
      decideFromExtensionAuthPhase({
        extensionId: extId,
        extensionSignedIn: true,
        extensionUserId: userA,
        websiteUserId: '',
        extensionIsAnonymous: false
      })
    ).toBe('auto_sign_in')
  })
})
