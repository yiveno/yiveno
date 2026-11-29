import { describe, expect, it } from 'vitest'

import {
  shouldOpenGettingStartedOnInstall,
  shouldShowFirstSaveGuidance
} from '@/core/capture/install-onboarding'

describe('install-onboarding', () => {
  it('首存引导：无书签无摘录时展示', () => {
    expect(
      shouldShowFirstSaveGuidance({
        excerptCaptureCount: 0,
        bookmarkCount: 0
      })
    ).toBe(true)
  })

  it('首存引导：仅有书签时不展示（勿误伤书签首召）', () => {
    expect(
      shouldShowFirstSaveGuidance({
        excerptCaptureCount: 0,
        bookmarkCount: 12
      })
    ).toBe(false)
  })

  it('首存引导：已有摘录时不展示', () => {
    expect(
      shouldShowFirstSaveGuidance({
        excerptCaptureCount: 1,
        bookmarkCount: 0
      })
    ).toBe(false)
  })

  it('仅在 reason=install 时打开 Getting Started', () => {
    expect(shouldOpenGettingStartedOnInstall('install')).toBe(true)
    expect(shouldOpenGettingStartedOnInstall('update')).toBe(false)
    expect(shouldOpenGettingStartedOnInstall('chrome_update')).toBe(false)
  })
})
