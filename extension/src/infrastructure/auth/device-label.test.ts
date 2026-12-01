import { describe, expect, it } from 'vitest'

import { getDeviceLabelAndPlatform } from './device-label'

describe('getDeviceLabelAndPlatform', () => {
  it('Chrome on macOS（userAgentData.platform）+ 主版本', () => {
    expect(
      getDeviceLabelAndPlatform({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        platform: 'MacIntel',
        userAgentData: { platform: 'macOS' }
      })
    ).toEqual({ deviceLabel: 'Chrome on macOS', platform: 'macOS', browserVersion: '131' })
  })

  it('Edge on Windows：含 Chrome/ 时取 Edg/ 主版本', () => {
    expect(
      getDeviceLabelAndPlatform({
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/121.0.0.0',
        platform: 'Win32',
        userAgentData: { platform: 'Windows' }
      })
    ).toEqual({ deviceLabel: 'Edge on Windows', platform: 'Windows', browserVersion: '121' })
  })

  it('Firefox / Opera / Brave 主版本；Safari 取 Version/', () => {
    expect(
      getDeviceLabelAndPlatform({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.0) Gecko/20100101 Firefox/128.0',
        platform: 'MacIntel',
        userAgentData: { platform: 'macOS' }
      }).browserVersion
    ).toBe('128')

    expect(
      getDeviceLabelAndPlatform({
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 OPR/106.0.0.0',
        platform: 'Win32',
        userAgentData: { platform: 'Windows' }
      }).browserVersion
    ).toBe('106')

    expect(
      getDeviceLabelAndPlatform({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Brave/1.70.0',
        platform: 'MacIntel',
        userAgentData: { platform: 'macOS' }
      })
    ).toEqual({ deviceLabel: 'Brave on macOS', platform: 'macOS', browserVersion: '1' })

    expect(
      getDeviceLabelAndPlatform({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15',
        platform: 'MacIntel'
      }).browserVersion
    ).toBe('17')
  })

  it('navigator 缺失 / 空 UA → 空串', () => {
    expect(getDeviceLabelAndPlatform({ userAgent: '', platform: '' })).toEqual({
      deviceLabel: '',
      platform: '',
      browserVersion: ''
    })
  })
})
