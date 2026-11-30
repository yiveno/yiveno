import { describe, expect, it } from 'vitest'

import {
  msUntilCaptchaRetry,
  resolveCloudPrepFailedCopyKey,
  resolveCloudPreparationStatus
} from '@/core/identity/anonymous-captcha-retry'
import { AnonymousCaptchaStateSchema } from '@/core/identity/pending-anonymous-session'

describe('AnonymousCaptchaStateSchema reason 兼容', () => {
  it('无 reason 的旧状态可解析', () => {
    expect(
      AnonymousCaptchaStateSchema.parse({
        lastFailedAt: '2026-11-30T00:00:00.000Z',
        count: 1
      }).reason
    ).toBeUndefined()
  })

  it('带 reason 可解析', () => {
    expect(
      AnonymousCaptchaStateSchema.parse({
        lastFailedAt: '2026-11-30T00:00:00.000Z',
        count: 2,
        reason: 'timeout'
      }).reason
    ).toBe('timeout')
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

describe('resolveCloudPrepFailedCopyKey', () => {
  it('timeout → timeout key', () => {
    expect(resolveCloudPrepFailedCopyKey('timeout')).toBe('sidepanel_cloud_prep_failed_timeout')
  })

  it('unreachable / 缺省 / null → unreachable key', () => {
    expect(resolveCloudPrepFailedCopyKey('unreachable')).toBe(
      'sidepanel_cloud_prep_failed_unreachable'
    )
    expect(resolveCloudPrepFailedCopyKey(undefined)).toBe('sidepanel_cloud_prep_failed_unreachable')
    expect(resolveCloudPrepFailedCopyKey(null)).toBe('sidepanel_cloud_prep_failed_unreachable')
  })
})

describe('msUntilCaptchaRetry', () => {
  const now = Date.parse('2026-11-30T12:00:00.000Z')

  it('未来时间 → 正剩余毫秒', () => {
    expect(msUntilCaptchaRetry('2026-11-30T12:00:05.000Z', now)).toBe(5_000)
  })

  it('已到期 → 0', () => {
    expect(msUntilCaptchaRetry('2026-11-30T11:59:00.000Z', now)).toBe(0)
    expect(msUntilCaptchaRetry('2026-11-30T12:00:00.000Z', now)).toBe(0)
  })

  it('无效 ISO → null', () => {
    expect(msUntilCaptchaRetry('not-a-date', now)).toBeNull()
    expect(msUntilCaptchaRetry('', now)).toBeNull()
  })
})
