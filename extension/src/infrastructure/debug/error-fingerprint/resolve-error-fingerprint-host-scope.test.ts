/**
 * hostScope pathname 映射：settings 不得标成 SidePanel。
 */
import { describe, expect, it } from 'vitest'

import {
  resolveErrorFingerprintHostScope,
  resolveErrorFingerprintHostScopeFromLocation
} from '@/infrastructure/debug/error-fingerprint/resolve-error-fingerprint-host-scope'

describe('resolveErrorFingerprintHostScope', () => {
  it('按扩展页入口映射真实 surface', () => {
    expect(resolveErrorFingerprintHostScope('/settings.html')).toBe('Settings')
    expect(resolveErrorFingerprintHostScope('/sidepanel.html')).toBe('SidePanel')
    expect(resolveErrorFingerprintHostScope('/vault.html')).toBe('Vault')
    expect(resolveErrorFingerprintHostScope('/detail.html')).toBe('Detail')
    expect(resolveErrorFingerprintHostScope('/getting-started.html')).toBe('GettingStarted')
    expect(resolveErrorFingerprintHostScope('/review.html')).toBe('Review')
    expect(resolveErrorFingerprintHostScope('/probe-console.html')).toBe('DevProbe')
  })

  it('兼容 chrome-extension 全路径与仅文件名', () => {
    expect(
      resolveErrorFingerprintHostScope('/abcdefghijklmnopabcdefghijklmnop/settings.html')
    ).toBe('Settings')
    expect(resolveErrorFingerprintHostScope('settings.html')).toBe('Settings')
  })

  it('未知路径不冒充 SidePanel', () => {
    expect(resolveErrorFingerprintHostScope('/unknown.html')).toBe('ExtensionPage')
    expect(resolveErrorFingerprintHostScope('/')).toBe('ExtensionPage')
  })

  it('FromLocation 读 pathname', () => {
    expect(resolveErrorFingerprintHostScopeFromLocation({ pathname: '/settings.html' })).toBe(
      'Settings'
    )
  })
})
