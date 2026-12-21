import { describe, expect, it } from 'vitest'

import { getDeviceLabelAndPlatform } from './device-label'

describe('getDeviceLabelAndPlatform', () => {
  it('Chrome on macOS（brands + userAgentData.platform）', () => {
    expect(
      getDeviceLabelAndPlatform({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        userAgentData: {
          platform: 'macOS',
          brands: [
            { brand: 'Chromium', version: '131' },
            { brand: 'Google Chrome', version: '131' },
            { brand: 'Not_A Brand', version: '24' }
          ]
        }
      })
    ).toEqual({
      deviceLabel: 'Chrome on macOS',
      platform: 'macOS',
      browserVersion: 'Chrome 131'
    })
  })

  it('Edge on Windows：brands 优先于 UA 中的 Chrome/', () => {
    expect(
      getDeviceLabelAndPlatform({
        userAgent:
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/121.0.0.0',
        userAgentData: {
          platform: 'Windows',
          brands: [
            { brand: 'Chromium', version: '120' },
            { brand: 'Microsoft Edge', version: '121' },
            { brand: 'Not_A Brand', version: '24' }
          ]
        }
      })
    ).toEqual({
      deviceLabel: 'Edge on Windows',
      platform: 'Windows',
      browserVersion: 'Edge 121'
    })
  })

  it('Opera / Brave brands；无 brands 时 UA 兜底', () => {
    expect(
      getDeviceLabelAndPlatform({
        userAgentData: {
          platform: 'Windows',
          brands: [
            { brand: 'Opera', version: '106' },
            { brand: 'Chromium', version: '120' },
            { brand: 'Not_A Brand', version: '24' }
          ]
        }
      })
    ).toEqual({
      deviceLabel: 'Opera on Windows',
      platform: 'Windows',
      browserVersion: 'Opera 106'
    })

    expect(
      getDeviceLabelAndPlatform({
        userAgentData: {
          platform: 'macOS',
          brands: [
            { brand: 'Brave', version: '130' },
            { brand: 'Chromium', version: '130' },
            { brand: 'Not_A Brand', version: '24' }
          ]
        }
      })
    ).toEqual({
      deviceLabel: 'Brave on macOS',
      platform: 'macOS',
      browserVersion: 'Brave 130'
    })

    // 无 brands：UA 关键词兜底（仍输出 Chrome on …）
    expect(
      getDeviceLabelAndPlatform({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        userAgentData: { platform: 'macOS' }
      })
    ).toEqual({
      deviceLabel: 'Chrome on macOS',
      platform: 'macOS',
      browserVersion: 'Chrome 131'
    })
  })

  it('扩展侧不解析 Firefox/Safari；缺 platform → 仅浏览器', () => {
    expect(
      getDeviceLabelAndPlatform({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14.0) Gecko/20100101 Firefox/128.0',
        userAgentData: { platform: 'macOS' }
      })
    ).toEqual({
      deviceLabel: 'macOS',
      platform: 'macOS',
      browserVersion: ''
    })

    expect(
      getDeviceLabelAndPlatform({
        userAgent:
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15',
        userAgentData: {
          platform: 'macOS',
          brands: [{ brand: 'Google Chrome', version: '131' }]
        }
      }).browserVersion
    ).toBe('Chrome 131')
  })

  it('navigator 缺失 / 空 → 空串', () => {
    expect(getDeviceLabelAndPlatform({ userAgent: '' })).toEqual({
      deviceLabel: '',
      platform: '',
      browserVersion: ''
    })
  })
})
