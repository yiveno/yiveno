/**
 * publishable-single-source：派生来源 / 格式门 / target 必需集。
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, test } from 'bun:test'

import { DEV_KEYCHAIN_KEYS, KEY_META, WRANGLER_PUBLIC_AUTHORITY_KEYS } from './env-manifest.mjs'
import {
  applyWranglerPublicAuthority,
  collectPublishableFormatErrors,
  getRequiredKeysForTarget,
  hasWrappedQuotes,
  isPublishableAnonKey
} from './env-publishable-authority.mjs'

const scriptDir = dirname(fileURLToPath(import.meta.url))

describe('publishable-single-source', () => {
  test('派生来源=toml：authority 元数据 + apply 覆盖源/钥匙串值', () => {
    for (const key of WRANGLER_PUBLIC_AUTHORITY_KEYS) {
      expect(DEV_KEYCHAIN_KEYS).not.toContain(key)
    }
    for (const key of [
      'SUPABASE_ANON_KEY',
      'VITE_SUPABASE_ANON_KEY',
      'PUBLIC_SUPABASE_ANON_KEY',
      'TURNSTILE_SITE_KEY',
      'PUBLIC_TURNSTILE_SITE_KEY'
    ]) {
      expect(WRANGLER_PUBLIC_AUTHORITY_KEYS).toContain(key)
      const meta = KEY_META.find(row => row.key === key)
      expect(meta?.category).toBe('public')
      expect(meta?.authority || '').toMatch(/wrangler\.toml|wrangler/)
    }

    const applied = applyWranglerPublicAuthority(
      {
        SUPABASE_ANON_KEY: 'from-keychain-stale',
        VITE_SUPABASE_ANON_KEY: 'from-keychain-stale',
        PUBLIC_TURNSTILE_SITE_KEY: 'from-keychain-site',
        SUPABASE_URL: 'https://stale.example.supabase.co'
      },
      {
        SUPABASE_URL: 'https://from-toml.supabase.co',
        SUPABASE_ANON_KEY: 'sb_publishable_from_toml_abc',
        TURNSTILE_SITE_KEY: '0x4AAAAAAfromToml'
      }
    )

    expect(applied.SUPABASE_URL).toBe('https://from-toml.supabase.co')
    expect(applied.VITE_SUPABASE_URL).toBe('https://from-toml.supabase.co')
    expect(applied.PUBLIC_SUPABASE_URL).toBe('https://from-toml.supabase.co')
    expect(applied.SUPABASE_ANON_KEY).toBe('sb_publishable_from_toml_abc')
    expect(applied.VITE_SUPABASE_ANON_KEY).toBe('sb_publishable_from_toml_abc')
    expect(applied.PUBLIC_SUPABASE_ANON_KEY).toBe('sb_publishable_from_toml_abc')
    expect(applied.TURNSTILE_SITE_KEY).toBe('0x4AAAAAAfromToml')
    expect(applied.PUBLIC_TURNSTILE_SITE_KEY).toBe('0x4AAAAAAfromToml')
  })

  test('sitekey 引号拒绝', () => {
    expect(hasWrappedQuotes('"0x4AAAAAAabc"')).toBe(true)
    expect(hasWrappedQuotes("'0x4AAAAAAabc'")).toBe(true)
    expect(hasWrappedQuotes('0x4AAAAAAabc')).toBe(false)

    const errors = collectPublishableFormatErrors({
      PUBLIC_TURNSTILE_SITE_KEY: '"0x4AAAAAAabc"'
    })
    expect(errors.some(e => e.includes('must not be wrapped in quotes'))).toBe(true)
  })

  test('publishable 前缀拒绝', () => {
    expect(isPublishableAnonKey('sb_publishable_ok')).toBe(true)
    expect(isPublishableAnonKey('eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.anon.sig')).toBe(false)
    expect(isPublishableAnonKey('sb_secret_nope')).toBe(false)

    const errors = collectPublishableFormatErrors({
      SUPABASE_ANON_KEY: 'not_publishable',
      VITE_SUPABASE_ANON_KEY: 'eyJ.role.anon'
    })
    expect(errors.some(e => e.includes('SUPABASE_ANON_KEY must start with'))).toBe(true)
    expect(errors.some(e => e.includes('VITE_SUPABASE_ANON_KEY must start with'))).toBe(true)
  })

  test('extension target 无 service role 通过', () => {
    const required = getRequiredKeysForTarget('extension')
    expect(required).toEqual(['SUPABASE_URL', 'SUPABASE_ANON_KEY'])
    expect(required).not.toContain('SUPABASE_SERVICE_ROLE_KEY')
    expect(required).not.toContain('TURNSTILE_SECRET_KEY')

    const website = getRequiredKeysForTarget('website')
    expect(website).toContain('PUBLIC_TURNSTILE_SITE_KEY')
    expect(website).not.toContain('SUPABASE_SERVICE_ROLE_KEY')

    const worker = getRequiredKeysForTarget('worker')
    expect(worker).toContain('SUPABASE_SERVICE_ROLE_KEY')

    const all = getRequiredKeysForTarget('all')
    expect(all).toContain('SUPABASE_SERVICE_ROLE_KEY')
  })

  test('run-worker-dev：publishable 读 toml，缺真密钥才走钥匙串 ERR', () => {
    const source = readFileSync(join(scriptDir, 'run-worker-dev.mjs'), 'utf8')
    expect(source).toContain('applyWranglerPublicAuthority')
    expect(source).toContain('parseWranglerTopVars')
    expect(source).toContain('WRANGLER_PUBLIC_AUTHORITY_KEYS')
    expect(source).toContain('formatDevKeychainMissingMessage(missingSecrets)')
    expect(source).not.toMatch(/formatDevKeychainMissingMessage\(\s*missingRequired\s*\)/)
    expect(source).toMatch(/worker\/wrangler\.toml \[vars\] 缺少公开键/)
  })
})
