import { describe, expect, it } from 'vitest'

import {
  ACCOUNT_DEVICE_EXTENSION_ID_DEV,
  ACCOUNT_DEVICE_EXTENSION_ID_PROD,
  buildDeviceMetaSegments,
  buildRevokeConfirmSummary,
  collectCandidateExtensionIds,
  deviceEnvUnknownSuffix,
  formatBrowserVersionPart,
  formatDeviceLastSeenDisplay,
  formatDeviceRelativeTime,
  formatDeviceShortCode,
  resolveDeviceEnvKind,
  sortDevicesForAccountDisplay
} from './account-device-display'

describe('account-device-display', () => {
  it('环境徽标映射：开发版 / 正式版 / 未知后 4 位 / 空不显示', () => {
    expect(resolveDeviceEnvKind(ACCOUNT_DEVICE_EXTENSION_ID_DEV)).toBe('dev')
    expect(resolveDeviceEnvKind(ACCOUNT_DEVICE_EXTENSION_ID_PROD)).toBe('prod')
    expect(resolveDeviceEnvKind('abcdefghijklmnop')).toBe('unknown')
    expect(deviceEnvUnknownSuffix('abcdefghijklmnop')).toBe('mnop')
    expect(resolveDeviceEnvKind('')).toBeNull()
    expect(resolveDeviceEnvKind(null)).toBeNull()
  })

  it('短码取 deviceId 前 6 位大写', () => {
    expect(formatDeviceShortCode('abcdef12-3456-7890-abcd-ef1234567890')).toBe('ABCDEF')
  })

  it('版本片段直接显示存库整串；空则跳过', () => {
    expect(formatBrowserVersionPart('Chrome 131')).toBe('Chrome 131')
    expect(formatBrowserVersionPart('  Edge 120  ')).toBe('Edge 120')
    expect(formatBrowserVersionPart('')).toBeNull()
    expect(formatBrowserVersionPart(null)).toBeNull()
  })

  it('当前设备置顶；其余按 lastSeenAt 倒序', () => {
    const devices = [
      { deviceId: 'a', lastSeenAt: '2026-01-01T00:00:00.000Z', name: 'A' },
      { deviceId: 'b', lastSeenAt: '2026-01-03T00:00:00.000Z', name: 'B' },
      { deviceId: 'c', lastSeenAt: '2026-01-02T00:00:00.000Z', name: 'C' }
    ]
    expect(sortDevicesForAccountDisplay(devices, 'a').map(d => d.deviceId)).toEqual(['a', 'b', 'c'])
    expect(sortDevicesForAccountDisplay(devices, null).map(d => d.deviceId)).toEqual([
      'b',
      'c',
      'a'
    ])
  })

  it('候选扩展 id 去重保序', () => {
    expect(
      collectCandidateExtensionIds({
        pendingExtensionId: 'pending',
        lastConnectedExtensionId: 'pending',
        deviceExtensionIds: ['dev', null, 'pending', 'prod']
      })
    ).toEqual(['pending', 'dev', 'prod'])
  })

  it('次行片段与撤销文案拼装', () => {
    expect(
      buildDeviceMetaSegments({
        platform: 'macOS',
        name: 'My laptop',
        browserVersion: 'Chrome 131',
        deviceId: 'abcdef12-3456',
        lastSeenLabel: 'Feb 1, 2026, 12:00 PM (2 hours ago)',
        createdLabel: 'November 20, 2026, 03:00 PM',
        lastSeenPrefix: 'Last active',
        createdPrefix: 'Created'
      })
    ).toEqual([
      'macOS',
      'Chrome 131',
      '#ABCDEF',
      'Last active Feb 1, 2026, 12:00 PM (2 hours ago)',
      'Created November 20, 2026, 03:00 PM'
    ])

    expect(
      buildRevokeConfirmSummary({
        name: 'Chrome on macOS',
        deviceId: 'abcdef12-3456',
        createdLabel: 'November 20, 2026, 03:00 PM'
      })
    ).toBe('Chrome on macOS · #ABCDEF · November 20, 2026, 03:00 PM')
  })

  it('相对时间档位与 30 天回退', () => {
    const now = Date.parse('2026-02-01T12:00:00.000Z')
    const copy = {
      justNow: 'Just now',
      minutesAgo: (n: number) => `${n}m`,
      hoursAgo: (n: number) => `${n}h`,
      daysAgo: (n: number) => `${n}d`
    }
    const abs = () => 'ABS'
    expect(formatDeviceRelativeTime('2026-02-01T11:59:30.000Z', now, abs, copy)).toBe('Just now')
    expect(formatDeviceRelativeTime('2026-02-01T11:40:00.000Z', now, abs, copy)).toBe('20m')
    expect(formatDeviceRelativeTime('2026-02-01T09:00:00.000Z', now, abs, copy)).toBe('3h')
    expect(formatDeviceRelativeTime('2026-01-30T12:00:00.000Z', now, abs, copy)).toBe('2d')
    expect(formatDeviceRelativeTime('2025-12-01T12:00:00.000Z', now, abs, copy)).toBe('ABS')
  })

  it('最后活跃：日期+时分（相对）；超窗仅绝对', () => {
    const now = Date.parse('2026-02-01T12:00:00.000Z')
    const copy = {
      justNow: 'Just now',
      minutesAgo: (n: number) => `${n}m`,
      hoursAgo: (n: number) => `${n}h`,
      daysAgo: (n: number) => `${n}d`
    }
    const abs = () => 'ABS'
    expect(formatDeviceLastSeenDisplay('2026-02-01T11:59:30.000Z', now, abs, copy)).toBe(
      'ABS (Just now)'
    )
    expect(formatDeviceLastSeenDisplay('2026-02-01T09:00:00.000Z', now, abs, copy)).toBe('ABS (3h)')
    expect(formatDeviceLastSeenDisplay('2025-12-01T12:00:00.000Z', now, abs, copy)).toBe('ABS')
  })
})
