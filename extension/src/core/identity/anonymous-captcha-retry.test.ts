import { describe, expect, it } from 'vitest'

import {
  resolveCloudPreparationStatus,
  shouldShowAnonymousCaptchaRetry
} from '@/core/identity/anonymous-captcha-retry'

describe('shouldShowAnonymousCaptchaRetry', () => {
  it('仅 captcha 失败且未登录时出现', () => {
    expect(
      shouldShowAnonymousCaptchaRetry({
        signedIn: false,
        anonymousCaptchaRetryNeeded: true
      })
    ).toBe(true)
  })

  it('未失败且非 pending 不出现', () => {
    expect(
      shouldShowAnonymousCaptchaRetry({
        signedIn: false,
        anonymousCaptchaRetryNeeded: false
      })
    ).toBe(false)
  })

  it('pending 且未登录时出现', () => {
    expect(
      shouldShowAnonymousCaptchaRetry({
        signedIn: false,
        anonymousCaptchaRetryNeeded: false,
        anonymousSessionPending: true
      })
    ).toBe(true)
  })

  it('孤儿态（有 binding 语义：非 pending）不因 pending 显示', () => {
    expect(
      shouldShowAnonymousCaptchaRetry({
        signedIn: false,
        anonymousCaptchaRetryNeeded: false,
        anonymousSessionPending: false
      })
    ).toBe(false)
  })

  it('正式账号已登录不出现', () => {
    expect(
      shouldShowAnonymousCaptchaRetry({
        signedIn: true,
        isAnonymous: false,
        anonymousCaptchaRetryNeeded: true
      })
    ).toBe(false)
  })

  it('匿名已登录且仍标需重试时出现', () => {
    expect(
      shouldShowAnonymousCaptchaRetry({
        signedIn: true,
        isAnonymous: true,
        anonymousCaptchaRetryNeeded: true
      })
    ).toBe(true)
  })

  it('pending 但已登录不出现', () => {
    expect(
      shouldShowAnonymousCaptchaRetry({
        signedIn: true,
        anonymousCaptchaRetryNeeded: false,
        anonymousSessionPending: true
      })
    ).toBe(false)
  })
})

describe('resolveCloudPreparationStatus', () => {
  it('signedIn 未知 → null', () => {
    expect(
      resolveCloudPreparationStatus({
        signedIn: null,
        anonymousSessionPending: true,
        anonymousCaptchaRetryNeeded: true
      })
    ).toBeNull()
  })

  it('captcha 失败 → failed（优先于 pending）', () => {
    expect(
      resolveCloudPreparationStatus({
        signedIn: false,
        anonymousSessionPending: true,
        anonymousCaptchaRetryNeeded: true
      })
    ).toBe('failed')
  })

  it('pending 且未失败 → preparing', () => {
    expect(
      resolveCloudPreparationStatus({
        signedIn: false,
        anonymousSessionPending: true,
        anonymousCaptchaRetryNeeded: false
      })
    ).toBe('preparing')
  })

  it('已有会话且未失败 → ready', () => {
    expect(
      resolveCloudPreparationStatus({
        signedIn: true,
        anonymousSessionPending: false,
        anonymousCaptchaRetryNeeded: false
      })
    ).toBe('ready')
    expect(
      resolveCloudPreparationStatus({
        signedIn: false,
        anonymousSessionPending: false,
        anonymousCaptchaRetryNeeded: false
      })
    ).toBe('ready')
  })
})
