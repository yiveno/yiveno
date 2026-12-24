import { beforeEach, describe, expect, it, vi } from 'vitest'

const storage = vi.hoisted(() => ({ value: null as Record<string, unknown> | null }))

vi.mock('@/infrastructure/storage/chrome-storage-local', () => ({
  readChromeStorageLocal: vi.fn(async (key: string) => {
    if (key !== 'yiveno:sync_prefs' || storage.value == null) {
      return null
    }
    return storage.value
  }),
  writeChromeStorageLocal: vi.fn(async (key: string, value: Record<string, unknown>) => {
    if (key === 'yiveno:sync_prefs') {
      storage.value = value
    }
  })
}))

vi.mock('@/infrastructure/identity/sync-runtime-service', () => ({
  resetSyncRuntimeToDefault: vi.fn()
}))

import {
  clearMediaSyncBackoffFieldsInPrefs,
  getSyncPrefs
} from '@/infrastructure/identity/sync-prefs-service'

describe('clearMediaSyncBackoffFieldsInPrefs', () => {
  beforeEach(() => {
    storage.value = {
      enabled: true,
      mediaPushBackoff: {
        nextRetryAt: '2099-01-01T00:00:00.000Z',
        attemptCount: 3,
        lastErrorCode: 'r2_put_failed_403'
      },
      mediaPullBackoff: {
        nextRetryAt: '2099-01-01T00:00:00.000Z',
        attemptCount: 1
      }
    }
  })

  it('物理移除 mediaPushBackoff / mediaPullBackoff', async () => {
    await clearMediaSyncBackoffFieldsInPrefs()
    const prefs = await getSyncPrefs()
    expect(prefs.mediaPushBackoff).toBeUndefined()
    expect(prefs.mediaPullBackoff).toBeUndefined()
    expect(storage.value?.mediaPushBackoff).toBeUndefined()
    expect(storage.value?.mediaPullBackoff).toBeUndefined()
  })
})
