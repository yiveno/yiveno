import { describe, expect, it } from 'vitest'

import {
  resolveSidepanelBannerStack,
  shouldShowCloudCheckBanner,
  splitSidepanelBannerStack,
  type SidepanelBannerFlags
} from '@/pages/sidepanel/sidepanel-banner-stack'

function flags(partial: Partial<SidepanelBannerFlags>): SidepanelBannerFlags {
  return {
    offline: false,
    website_mismatch: false,
    sign_out_remap: false,
    website_connect: false,
    cloud_check: false,
    post_release: false,
    ...partial
  }
}

describe('resolveSidepanelBannerStack', () => {
  it('全量活跃：offline > mismatch > remap > connect > cloud_check > post_release', () => {
    expect(
      resolveSidepanelBannerStack(
        flags({
          offline: true,
          website_mismatch: true,
          sign_out_remap: true,
          website_connect: true,
          cloud_check: true,
          post_release: true
        })
      )
    ).toEqual([
      'offline',
      'website_mismatch',
      'sign_out_remap',
      'website_connect',
      'cloud_check',
      'post_release'
    ])
  })

  it('cloud_check 在 website_connect 之后、post_release 之前', () => {
    expect(
      resolveSidepanelBannerStack(
        flags({
          website_connect: true,
          cloud_check: true,
          post_release: true
        })
      )
    ).toEqual(['website_connect', 'cloud_check', 'post_release'])
  })

  it('只出低优先级：保持相对序，不含未活跃条', () => {
    expect(
      resolveSidepanelBannerStack(
        flags({
          cloud_check: true,
          post_release: true
        })
      )
    ).toEqual(['cloud_check', 'post_release'])
  })

  it('只出 1 条', () => {
    expect(resolveSidepanelBannerStack(flags({ sign_out_remap: true }))).toEqual(['sign_out_remap'])
  })
})

describe('splitSidepanelBannerStack', () => {
  it('全出时 visible 最多 2，其余进 overflow（含 cloud_check）', () => {
    const active = resolveSidepanelBannerStack(
      flags({
        offline: true,
        website_mismatch: true,
        sign_out_remap: true,
        website_connect: true,
        cloud_check: true,
        post_release: true
      })
    )
    expect(splitSidepanelBannerStack(active)).toEqual({
      visible: ['offline', 'website_mismatch'],
      overflow: ['sign_out_remap', 'website_connect', 'cloud_check', 'post_release']
    })
  })

  it('活跃 ≤2 时 overflow 为空', () => {
    expect(splitSidepanelBannerStack(['post_release'])).toEqual({
      visible: ['post_release'],
      overflow: []
    })
  })
})

describe('shouldShowCloudCheckBanner', () => {
  const readyNoGate = {
    anonymousCaptchaRetryNeeded: true,
    signedIn: false as boolean | null,
    libraryState: 'ready' as const,
    coldStartGateVisible: false
  }

  it('ready 且无门禁且 retryNeeded 且未登录 → true', () => {
    expect(shouldShowCloudCheckBanner(readyNoGate)).toBe(true)
  })

  it("libraryState 为 'empty' → false", () => {
    expect(shouldShowCloudCheckBanner({ ...readyNoGate, libraryState: 'empty' })).toBe(false)
  })

  it("libraryState 为 'unknown' → false", () => {
    expect(shouldShowCloudCheckBanner({ ...readyNoGate, libraryState: 'unknown' })).toBe(false)
  })

  it('coldStartGateVisible 为 true → false', () => {
    expect(shouldShowCloudCheckBanner({ ...readyNoGate, coldStartGateVisible: true })).toBe(false)
  })

  it('signedIn 为 true → false', () => {
    expect(shouldShowCloudCheckBanner({ ...readyNoGate, signedIn: true })).toBe(false)
  })

  it('anonymousCaptchaRetryNeeded 为 false → false', () => {
    expect(shouldShowCloudCheckBanner({ ...readyNoGate, anonymousCaptchaRetryNeeded: false })).toBe(
      false
    )
  })
})
