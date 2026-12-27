import { describe, expect, test } from 'bun:test'

import { DEV_KEYCHAIN_EXTRA_KEYS, DEV_KEYCHAIN_KEYS } from './env-manifest.mjs'
import {
  devKeychainAccount,
  devKeychainServiceName,
  shouldOmitKeychainSecretsFromDevVars
} from './dev-secrets-keychain.mjs'

describe('dev-secrets-keychain', () => {
  test('service 名为 yiveno-dev.<KEY>', () => {
    expect(devKeychainServiceName('SUPABASE_URL')).toBe('yiveno-dev.SUPABASE_URL')
  })

  test('account 为当前用户名', () => {
    expect(devKeychainAccount().length).toBeGreaterThan(0)
  })

  test('闭集含机密与非 wrangler 权威公开配置；不含 publishable/sitekey', () => {
    expect(DEV_KEYCHAIN_KEYS).toContain('MEDIA_R2_ACCESS_KEY_ID')
    expect(DEV_KEYCHAIN_KEYS).toContain('MEDIA_R2_SECRET_ACCESS_KEY')
    expect(DEV_KEYCHAIN_KEYS).toContain('SUPABASE_SERVICE_ROLE_KEY')
    expect(DEV_KEYCHAIN_KEYS).toContain('VITE_API_BASE_URL')
    expect(DEV_KEYCHAIN_KEYS).not.toContain('PUBLIC_TURNSTILE_SITE_KEY')
    expect(DEV_KEYCHAIN_KEYS).not.toContain('SUPABASE_ANON_KEY')
    expect(DEV_KEYCHAIN_KEYS).not.toContain('VITE_SUPABASE_ANON_KEY')
    for (const key of DEV_KEYCHAIN_EXTRA_KEYS) {
      expect(DEV_KEYCHAIN_KEYS).toContain(key)
    }
  })

  test('production profile 不从 dev.vars 剥离逻辑误开', () => {
    expect(shouldOmitKeychainSecretsFromDevVars('production')).toBe(false)
  })
})
