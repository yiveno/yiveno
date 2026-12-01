import { describe, expect, it } from 'vitest'

import { getDeviceLabelAndPlatform } from './device-label'

describe('getDeviceLabelAndPlatform', () => {
  it('Chrome on macOS（userAgentData.platform）+ 版本整串', () => {
    expect(
      getDeviceLabelAndPlatform({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        platform: 'MacIntel',
        userAgentData: { platform: 'macOS' }
      })
    ).toEqual({
      deviceLabel: 'Chrome on macOS',
      platform: 'macOS',
      browserVersion: 'Chrome 131'
    })
  })

  it('Edge on Windows：含 Chrome/ 时取 Edg/ 主版本', () => {
    expect(
      getDeviceLabelAndPlatform({
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/121.0.0.0',
        platform: 'Win32',
        userAgentData: { platform: 'Windows' }
      })
    ).toEqual({
      deviceLabel: 'Edge on Windows',
      platform: 'Windows',
      browserVersion: 'Edge 121'
    })
  })

  it('Firefox / Opera / Brave 整串；Safari 取 Version/', () => {
    expect(
      getDeviceLabelAndPlatform({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.0) Gecko/20100101 Firefox/128.0',
        platform: 'MacIntel',
        userAgentData: { platform: 'macOS' }
      }).browserVersion
    ).toBe('Firefox 128')

    expect(
      getDeviceLabelAndPlatform({
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 OPR/106.0.0.0',
        platform: 'Win32',
        userAgentData: { platform: 'Windows' }
      }).browserVersion
    ).toBe('Opera 106')

    // Brave 版本 token = Chrome/（Chromium 主版本）
    expect(
      getDeviceLabelAndPlatform({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Brave/1.70.0',
        platform: 'MacIntel',
        userAgentData: { platform: 'macOS' }
      })
    ).toEqual({
      deviceLabel: 'Brave on macOS',
      platform: 'macOS',
      browserVersion: 'Brave 130'
    })

    expect(
      getDeviceLabelAndPlatform({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15',
        platform: 'MacIntel'
      }).browserVersion
    ).toBe('Safari 17')
  })

  it('Safari Version/ token → Safari N；判不出版本 → 空串', () => {
    expect(
      getDeviceLabelAndPlatform({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15',
        platform: 'MacIntel',
        userAgentData: { platform: 'macOS' }
      })
    ).toEqual({
      deviceLabel: 'Safari on macOS',
      platform: 'macOS',
      browserVersion: 'Safari 17'
    })

    // 能判浏览器但无对应版本 token → 版本空串（仍有 deviceLabel）
    expect(
      getDeviceLabelAndPlatform({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15',
        platform: 'MacIntel',
        userAgentData: { platform: 'macOS' }
      }).browserVersion
    ).toBe('')
  })

  it('navigator 缺失 / 空 UA → 空串', () => {
    expect(getDeviceLabelAndPlatform({ userAgent: '', platform: '' })).toEqual({
      deviceLabel: '',
      platform: '',
      browserVersion: ''
    })
  })
})
