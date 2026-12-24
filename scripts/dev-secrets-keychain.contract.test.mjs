/**
 * dev Keychain 契约：命名、dev.vars 剥离、production 不启用。
 */

import { describe, expect, test } from 'bun:test'

import { DEV_KEYCHAIN_SECRET_KEYS } from './env-manifest.mjs'
import {
  devKeychainAccount,
  devKeychainServiceName,
  isDevKeychainSecretKey,
  shouldOmitKeychainSecretsFromDevVars
} from './dev-secrets-keychain.mjs'

describe('dev-secrets-keychain', () => {
  test('service 名为 yiveno-dev.<KEY>', () => {
    expect(devKeychainServiceName('MEDIA_R2_ACCESS_KEY_ID')).toBe(
      'yiveno-dev.MEDIA_R2_ACCESS_KEY_ID'
    )
  })

  test('account 为当前用户名', () => {
    expect(devKeychainAccount().length).toBeGreaterThan(0)
  })

  test('闭集含 MEDIA_R2 与 SUPABASE_SERVICE_ROLE_KEY', () => {
    expect(DEV_KEYCHAIN_SECRET_KEYS).toContain('MEDIA_R2_ACCESS_KEY_ID')
    expect(DEV_KEYCHAIN_SECRET_KEYS).toContain('MEDIA_R2_SECRET_ACCESS_KEY')
    expect(DEV_KEYCHAIN_SECRET_KEYS).toContain('SUPABASE_SERVICE_ROLE_KEY')
    expect(isDevKeychainSecretKey('PUBLIC_TURNSTILE_SITE_KEY')).toBe(false)
  })

  test('production profile 不从 dev.vars 剥离逻辑误开', () => {
    expect(shouldOmitKeychainSecretsFromDevVars('production')).toBe(false)
  })
})
