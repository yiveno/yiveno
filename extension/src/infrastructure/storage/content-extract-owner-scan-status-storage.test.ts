import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  CONTENT_EXTRACT_OWNER_SCAN_STATUS_SESSION_KEY,
  readContentExtractOwnerScanStatus,
  writeContentExtractOwnerScanStatus
} from '@/infrastructure/storage/content-extract-owner-scan-status-storage'

describe('content-extract-owner-scan-status-storage', () => {
  const store: Record<string, unknown> = {}

  beforeEach(() => {
    for (const key of Object.keys(store)) {
      delete store[key]
    }
    vi.stubGlobal('chrome', {
      storage: {
        session: {
          get: vi.fn(async (key: string) => ({ [key]: store[key] })),
          set: vi.fn(async (items: Record<string, unknown>) => {
            Object.assign(store, items)
          })
        }
      }
    })
  })

  it('写入后可读回跨窗命中状态', async () => {
    await writeContentExtractOwnerScanStatus({
      kind: 'found_beyond_legacy_cap',
      urlKey: 'https://example.com/a',
      scannedCount: 5001,
      recordedAt: '2026-12-06T01:00:00.000Z',
      itemId: 'item-1'
    })

    expect(store[CONTENT_EXTRACT_OWNER_SCAN_STATUS_SESSION_KEY]).toMatchObject({
      kind: 'found_beyond_legacy_cap',
      scannedCount: 5001,
      itemId: 'item-1'
    })
    await expect(readContentExtractOwnerScanStatus()).resolves.toEqual({
      kind: 'found_beyond_legacy_cap',
      urlKey: 'https://example.com/a',
      scannedCount: 5001,
      recordedAt: '2026-12-06T01:00:00.000Z',
      itemId: 'item-1'
    })
  })

  it('损坏载荷读成 null', async () => {
    store[CONTENT_EXTRACT_OWNER_SCAN_STATUS_SESSION_KEY] = { kind: 'nope' }
    await expect(readContentExtractOwnerScanStatus()).resolves.toBeNull()
  })
})
