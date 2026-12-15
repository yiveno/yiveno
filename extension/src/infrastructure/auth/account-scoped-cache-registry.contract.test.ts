/**
 * 账号级缓存注册表契约：已知账号级 storage key 必须出现在注册表，
 * 且字面量与各模块 STORAGE_KEY 常量一致。新增账号级 key → 先登记，否则本测红。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { SUBSCRIPTION_SNAPSHOT_STORAGE_KEY } from '@/core/identity/subscription-snapshot'
import { SYNC_PREFS_STORAGE_KEY } from '@/core/identity/sync-prefs'
import { SYNC_RUNTIME_STORAGE_KEY } from '@/core/identity/sync-runtime'
import {
  AUTH_LAST_REFRESHED_AT_KEY,
  AUTH_LAST_VALIDATED_AT_KEY
} from '@/infrastructure/auth/auth-validation-timestamp'
import { HOSTED_QUOTA_BACKOFF_STORAGE_KEY } from '@/infrastructure/ai/hosted-quota-api-client'
import { EMBED_QUOTA_BREAKER_STORAGE_KEY } from '@/infrastructure/ai/embed-quota-circuit-breaker'
import { EMBED_TRANSIENT_BREAKER_STORAGE_KEY } from '@/infrastructure/ai/embed-transient-circuit-breaker'
import { PORTRAIT_CLUSTER_CACHE_STORAGE_KEY } from '@/infrastructure/storage/portrait-cluster-cache-storage'
import { PORTRAIT_NARRATIVE_CACHE_STORAGE_KEY } from '@/infrastructure/storage/portrait-narrative-cache-storage'
import {
  ACCOUNT_SCOPED_CACHE_CLEARERS,
  listAccountScopedStorageKeys
} from '@/infrastructure/auth/account-scoped-cache-registry'

/** 模块常量 → 必须在注册表（遗漏即红）。 */
const REQUIRED_FROM_MODULE_CONSTANTS = [
  SUBSCRIPTION_SNAPSHOT_STORAGE_KEY,
  AUTH_LAST_VALIDATED_AT_KEY,
  AUTH_LAST_REFRESHED_AT_KEY,
  SYNC_PREFS_STORAGE_KEY,
  SYNC_RUNTIME_STORAGE_KEY,
  HOSTED_QUOTA_BACKOFF_STORAGE_KEY,
  EMBED_QUOTA_BREAKER_STORAGE_KEY,
  EMBED_TRANSIENT_BREAKER_STORAGE_KEY,
  PORTRAIT_CLUSTER_CACHE_STORAGE_KEY,
  PORTRAIT_NARRATIVE_CACHE_STORAGE_KEY
] as const

/** 设备级 / 全局级 — 不得误入注册表。 */
const FORBIDDEN_DEVICE_OR_GLOBAL_KEYS = [
  'yiveno:extension_install_id',
  'yiveno:trial_token_session',
  'yiveno.userSettings',
  'yiveno:local_profile',
  'yiveno.installOnboardingDone',
  'yiveno.colorModePreference',
  'yiveno.accentPreference'
] as const

describe('account-scoped-cache-registry contract', () => {
  it('模块 STORAGE_KEY 常量均已登记', () => {
    const registered = new Set(listAccountScopedStorageKeys())
    for (const key of REQUIRED_FROM_MODULE_CONSTANTS) {
      expect(registered.has(key), `未登记账号级 key: ${key}`).toBe(true)
    }
  })

  it('设备级 / 全局级 key 不得出现在注册表', () => {
    const registered = new Set(listAccountScopedStorageKeys())
    for (const key of FORBIDDEN_DEVICE_OR_GLOBAL_KEYS) {
      expect(registered.has(key), `误登记非账号级 key: ${key}`).toBe(false)
    }
  })

  it('注册表源文件含 llmParseCache 内存项（无 storage key）', () => {
    const llm = ACCOUNT_SCOPED_CACHE_CLEARERS.find(e => e.id === 'llmParseCache')
    expect(llm).toBeDefined()
    expect(llm!.storageKeys).toEqual([])
  })

  it('注册表源文件仍导出 clearAllAccountScopedCaches', () => {
    const abs = join(import.meta.dirname, 'account-scoped-cache-registry.ts')
    const source = readFileSync(abs, 'utf8')
    expect(source).toContain('export async function clearAllAccountScopedCaches')
    expect(source).toContain('ACCOUNT_SCOPED_CACHE_CLEARERS')
  })
})
