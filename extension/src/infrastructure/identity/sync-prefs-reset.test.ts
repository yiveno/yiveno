/**
 * F-02：退出 / 重置后 syncPrefs 无水位；旧水位备份会使 pending 非零。
 * 同批镜像清 yiveno:sync_runtime。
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
import { SYNC_RUNTIME_STORAGE_KEY } from '@/core/identity/sync-runtime'
import {
  getSyncPrefs,
  resetSyncPrefsToDefault,
  setSyncPrefs
} from '@/infrastructure/identity/sync-prefs-service'
import { setSyncRuntime } from '@/infrastructure/identity/sync-runtime-service'

describe('syncPrefs 水位重置（F-02）', () => {
  beforeEach(() => {
    storage.bag = {}
  })

  it('resetSyncPrefsToDefault 物理移除水位并镜像清 sync_runtime', async () => {
    await setSyncPrefs({
      enabled: true,
      lastPushedAt: '2026-02-01T12:00:00.000Z',
      lastPulledAt: '2026-02-01T11:00:00.000Z',
      assetLastPushedAt: '2026-02-01T12:30:00.000Z',
      assetLastPulledAt: '2026-02-01T11:30:00.000Z'
    })
    await setSyncRuntime({
      state: 'error',
      lastCompletedAt: '2026-02-01T12:00:00.000Z',
      lastErrorCode: 'SYNC_INCREMENTAL_FAILED'
    })
    expect(storage.bag[SYNC_PREFS_STORAGE_KEY]).toMatchObject({
      lastPushedAt: '2026-02-01T12:00:00.000Z',
      lastPulledAt: '2026-02-01T11:00:00.000Z',
      assetLastPushedAt: '2026-02-01T12:30:00.000Z',
      assetLastPulledAt: '2026-02-01T11:30:00.000Z'
    })
    expect(storage.bag[SYNC_RUNTIME_STORAGE_KEY]).toMatchObject({
      state: 'error',
      lastCompletedAt: '2026-02-01T12:00:00.000Z'
    })

    const next = await resetSyncPrefsToDefault()
    expect(next).toEqual({ enabled: false })
    expect(storage.bag[SYNC_PREFS_STORAGE_KEY]).toEqual({ enabled: false })
    expect('lastPushedAt' in (storage.bag[SYNC_PREFS_STORAGE_KEY] as object)).toBe(false)
    expect('lastPulledAt' in (storage.bag[SYNC_PREFS_STORAGE_KEY] as object)).toBe(false)
    expect('assetLastPushedAt' in (storage.bag[SYNC_PREFS_STORAGE_KEY] as object)).toBe(false)
    expect('assetLastPulledAt' in (storage.bag[SYNC_PREFS_STORAGE_KEY] as object)).toBe(false)
    expect(storage.bag[SYNC_RUNTIME_STORAGE_KEY]).toEqual({ state: 'idle' })

    const again = await getSyncPrefs()
    expect(again.lastPushedAt).toBeUndefined()
    expect(again.lastPulledAt).toBeUndefined()
    expect(again.assetLastPushedAt).toBeUndefined()
    expect(again.assetLastPulledAt).toBeUndefined()
  })
})
