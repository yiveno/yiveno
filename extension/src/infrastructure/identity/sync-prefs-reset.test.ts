/**
 * F-02：退出 / 重置后 syncPrefs 无水位；旧水位备份会使 pending 非零。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const storage = vi.hoisted(() => ({ bag: {} as Record<string, unknown> }))

vi.mock('@/infrastructure/storage/chrome-storage-local', () => ({
  readChromeStorageLocal: async (key: string) => storage.bag[key] ?? null,
  writeChromeStorageLocal: async (key: string, value: unknown) => {
    storage.bag[key] = value
  },
  removeChromeStorageLocal: async (key: string) => {
    delete storage.bag[key]
  }
}))

import { SYNC_PREFS_STORAGE_KEY } from '@/core/identity/sync-prefs'
import {
  getSyncPrefs,
  resetSyncPrefsToDefault,
  setSyncPrefs
} from '@/infrastructure/identity/sync-prefs-service'

describe('syncPrefs 水位重置（F-02）', () => {
  beforeEach(() => {
    storage.bag = {}
  })

  it('resetSyncPrefsToDefault 物理移除 lastPushedAt / lastPulledAt', async () => {
    await setSyncPrefs({
      enabled: true,
      lastPushedAt: '2026-02-01T12:00:00.000Z',
      lastPulledAt: '2026-02-01T11:00:00.000Z'
    })
    expect(storage.bag[SYNC_PREFS_STORAGE_KEY]).toMatchObject({
      lastPushedAt: '2026-02-01T12:00:00.000Z',
      lastPulledAt: '2026-02-01T11:00:00.000Z'
    })

    const next = await resetSyncPrefsToDefault()
    expect(next).toEqual({ enabled: false })
    expect(storage.bag[SYNC_PREFS_STORAGE_KEY]).toEqual({ enabled: false })
    expect('lastPushedAt' in (storage.bag[SYNC_PREFS_STORAGE_KEY] as object)).toBe(false)
    expect('lastPulledAt' in (storage.bag[SYNC_PREFS_STORAGE_KEY] as object)).toBe(false)

    const again = await getSyncPrefs()
    expect(again.lastPushedAt).toBeUndefined()
    expect(again.lastPulledAt).toBeUndefined()
  })
})
