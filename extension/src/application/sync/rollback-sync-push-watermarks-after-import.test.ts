import { beforeEach, describe, expect, it, vi } from 'vitest'

const getSyncPrefsMock = vi.hoisted(() => vi.fn())
const patchSyncPrefsMock = vi.hoisted(() => vi.fn(async () => undefined))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: getSyncPrefsMock,
  patchSyncPrefs: patchSyncPrefsMock
}))

import { rollbackSyncPushWatermarksAfterImport } from '@/application/sync/rollback-sync-push-watermarks-after-import'

describe('rollbackSyncPushWatermarksAfterImport', () => {
  beforeEach(() => {
    getSyncPrefsMock.mockReset()
    patchSyncPrefsMock.mockClear()
  })

  it('P1：三路 push 水位一并回退', async () => {
    getSyncPrefsMock.mockResolvedValue({
      enabled: true,
      lastPushedAt: '2026-06-01T00:00:00.000Z',
      assetLastPushedAt: '2026-05-01T00:00:00.000Z',
      mediaRefLastPushedAt: '2026-07-01T00:00:00.000Z'
    })

    await rollbackSyncPushWatermarksAfterImport(['2025-01-01T00:00:00.000Z'])

    expect(patchSyncPrefsMock).toHaveBeenCalledWith({
      lastPushedAt: '2025-01-01T00:00:00.000Z',
      assetLastPushedAt: '2025-01-01T00:00:00.000Z',
      mediaRefLastPushedAt: '2025-01-01T00:00:00.000Z'
    })
  })

  it('同步关闭或候选为空：不写', async () => {
    getSyncPrefsMock.mockResolvedValue({ enabled: false, lastPushedAt: '2026-06-01T00:00:00.000Z' })
    await rollbackSyncPushWatermarksAfterImport(['2025-01-01T00:00:00.000Z'])
    expect(patchSyncPrefsMock).not.toHaveBeenCalled()

    getSyncPrefsMock.mockResolvedValue({ enabled: true, lastPushedAt: '2026-06-01T00:00:00.000Z' })
    await rollbackSyncPushWatermarksAfterImport([])
    expect(patchSyncPrefsMock).not.toHaveBeenCalled()
  })
})
