import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/infrastructure/auth/device-label', () => ({
  getDeviceLabelAndPlatform: vi.fn(() => ({
    deviceLabel: 'Chrome on macOS',
    platform: 'macOS',
    browserVersion: 'Chrome 131'
  }))
}))

vi.mock('@/infrastructure/auth/extension-install-id', () => ({
  getOrCreateExtensionInstallId: vi.fn(async () => '11111111-1111-4111-8111-111111111111')
}))

import { normalizeUninstallRevokeToken } from './device-register-api-client'

const originalFetch = globalThis.fetch

beforeEach(() => {
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        get: vi.fn(async () => ({})),
        set: vi.fn(async () => undefined),
        remove: vi.fn(async () => undefined)
      }
    }
  })
})

afterEach(() => {
  globalThis.fetch = originalFetch
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('normalizeUninstallRevokeToken', () => {
  it('四态：字符串 / 空串 / 非字符串 / 缺失', () => {
    expect(normalizeUninstallRevokeToken('  tok_abc  ')).toBe('tok_abc')
    expect(normalizeUninstallRevokeToken('')).toBeNull()
    expect(normalizeUninstallRevokeToken('   ')).toBeNull()
    expect(normalizeUninstallRevokeToken(12)).toBeNull()
    expect(normalizeUninstallRevokeToken(null)).toBeNull()
    expect(normalizeUninstallRevokeToken(undefined)).toBeNull()
  })
})
