import { describe, expect, it } from 'vitest'

import { connectFailureMessageKey, normalizeConnectFailureCode } from './login-connect-error'

describe('login-connect-error', () => {
  it('normalize：未装 / API 不可达 / 过期 / 交接 / 账号冲突分流', () => {
    expect(normalizeConnectFailureCode('extension_unreachable')).toBe('extension_unreachable')
    expect(normalizeConnectFailureCode('api_unreachable')).toBe('api_unreachable')
    expect(normalizeConnectFailureCode('missing_connect_pending')).toBe('missing_connect_pending')
    expect(normalizeConnectFailureCode('missing_extension_id')).toBe('missing_extension_id')
    expect(normalizeConnectFailureCode('handoff_failed')).toBe('handoff_failed')
    expect(normalizeConnectFailureCode('account_mismatch')).toBe('account_mismatch')
    expect(normalizeConnectFailureCode('weird')).toBe('failed')
    expect(normalizeConnectFailureCode(null)).toBe('failed')
  })

  it('messageKey：未装≠API 不可达≠交接失败≠过期', () => {
    expect(connectFailureMessageKey('extension_unreachable')).toBe('login.error.connectUnreachable')
    expect(connectFailureMessageKey('api_unreachable')).toBe('login.error.connectApiUnreachable')
    expect(connectFailureMessageKey('missing_connect_pending')).toBe('login.error.connectExpired')
    expect(connectFailureMessageKey('handoff_failed')).toBe('login.error.connectFailed')
    expect(connectFailureMessageKey('account_mismatch')).toBe('login.error.connectAccountMismatch')
    expect(connectFailureMessageKey(null)).toBe('login.error.connectFailed')
  })
})
