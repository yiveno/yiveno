import { describe, expect, it } from 'vitest'

import {
  PRIVACY_BASE_SYNC_ACK_VERSION,
  PRIVACY_IMAGE_SYNC_ACK_VERSION,
  PRIVACY_NOTICE_VERSION,
  createDefaultPrivacyPrefs,
  hasAckedBaseSyncPrivacy,
  hasAckedCurrentPrivacyNotice,
  hasAckedImageSyncPrivacy
} from '@/core/identity/privacy-prefs'

describe('隐私 ack 阶梯', () => {
  it('默认未确认', () => {
    expect(hasAckedCurrentPrivacyNotice(createDefaultPrivacyPrefs())).toBe(false)
    expect(hasAckedBaseSyncPrivacy(createDefaultPrivacyPrefs())).toBe(false)
    expect(hasAckedImageSyncPrivacy(createDefaultPrivacyPrefs())).toBe(false)
  })

  it('v7 才算图片 + 当前全版', () => {
    expect(PRIVACY_NOTICE_VERSION).toBe(7)
    expect(PRIVACY_IMAGE_SYNC_ACK_VERSION).toBe(7)
    expect(
      hasAckedCurrentPrivacyNotice({
        noticeAckedVersion: PRIVACY_NOTICE_VERSION,
        noticeAckedAt: '2026-12-24T00:00:00.000Z'
      })
    ).toBe(true)
    expect(
      hasAckedImageSyncPrivacy({
        noticeAckedVersion: PRIVACY_NOTICE_VERSION,
        noticeAckedAt: '2026-12-24T00:00:00.000Z'
      })
    ).toBe(true)
  })

  it('v6 仅管文本 / asset，不算图片通道', () => {
    expect(PRIVACY_BASE_SYNC_ACK_VERSION).toBe(6)
    const v6 = {
      noticeAckedVersion: 6,
      noticeAckedAt: '2026-12-24T00:00:00.000Z'
    }
    expect(hasAckedBaseSyncPrivacy(v6)).toBe(true)
    expect(hasAckedImageSyncPrivacy(v6)).toBe(false)
    expect(hasAckedCurrentPrivacyNotice(v6)).toBe(false)
  })

  it('低于 v6 不算 base', () => {
    const v4 = {
      noticeAckedVersion: 4,
      noticeAckedAt: '2026-08-05T00:00:00.000Z'
    }
    expect(hasAckedBaseSyncPrivacy(v4)).toBe(false)
    expect(hasAckedImageSyncPrivacy(v4)).toBe(false)
  })
})
