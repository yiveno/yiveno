import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  bumpMemoryVaultRevision,
  LEGACY_MEMORY_REVISION_PRE_VAULT_KEY,
  MEMORY_VAULT_REVISION_LOCAL_KEY,
  migrateMemoryVaultRevisionKey
} from '@/infrastructure/storage/memory-vault-revision-storage'

describe('memory-vault-revision-storage 迁移', () => {
  const localStore = new Map<string, unknown>()

  beforeEach(() => {
    localStore.clear()
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: vi.fn(async (keys: string | string[]) => {
            const list = Array.isArray(keys) ? keys : [keys]
            const out: Record<string, unknown> = {}
            for (const key of list) {
              if (localStore.has(key)) {
                out[key] = localStore.get(key)
              }
            }
            return out
          }),
          set: vi.fn(async (items: Record<string, unknown>) => {
            for (const [key, value] of Object.entries(items)) {
              localStore.set(key, value)
            }
          }),
          remove: vi.fn(async (key: string | string[]) => {
            for (const k of Array.isArray(key) ? key : [key]) {
              localStore.delete(k)
            }
          })
        }
      }
    })
  })

  it('仅有旧 key 时：读旧写新删旧', async () => {
    localStore.set(LEGACY_MEMORY_REVISION_PRE_VAULT_KEY, 7)
    await migrateMemoryVaultRevisionKey()
    expect(localStore.get(MEMORY_VAULT_REVISION_LOCAL_KEY)).toBe(7)
    expect(localStore.has(LEGACY_MEMORY_REVISION_PRE_VAULT_KEY)).toBe(false)
  })

  it('已有新 key 时：只删旧 key，不覆盖新值', async () => {
    localStore.set(MEMORY_VAULT_REVISION_LOCAL_KEY, 3)
    localStore.set(LEGACY_MEMORY_REVISION_PRE_VAULT_KEY, 99)
    await migrateMemoryVaultRevisionKey()
    expect(localStore.get(MEMORY_VAULT_REVISION_LOCAL_KEY)).toBe(3)
    expect(localStore.has(LEGACY_MEMORY_REVISION_PRE_VAULT_KEY)).toBe(false)
  })

  it('bump 前自动迁移旧 revision', async () => {
    localStore.set(LEGACY_MEMORY_REVISION_PRE_VAULT_KEY, 4)
    const next = await bumpMemoryVaultRevision()
    expect(next).toBe(5)
    expect(localStore.get(MEMORY_VAULT_REVISION_LOCAL_KEY)).toBe(5)
    expect(localStore.has(LEGACY_MEMORY_REVISION_PRE_VAULT_KEY)).toBe(false)
  })
})
