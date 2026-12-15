/**
 * SyncPrefs asset 水位：parse 往返；缺失 = 从未对齐。
 */

import { describe, expect, it } from 'vitest'

import { createDefaultSyncPrefs, SyncPrefsSchema } from '@/core/identity/sync-prefs'

describe('SyncPrefs asset 水位', () => {
  it('parse 往返保留 assetLastPulledAt / assetLastPushedAt', () => {
    const raw = {
      enabled: true,
      lastPulledAt: '2026-02-01T11:00:00.000Z',
      lastPushedAt: '2026-02-01T12:00:00.000Z',
      assetLastPulledAt: '2026-02-01T11:30:00.000Z',
      assetLastPushedAt: '2026-02-01T12:30:00.000Z'
    }
    const parsed = SyncPrefsSchema.parse(raw)
    expect(parsed).toEqual(raw)
  })

  it('缺失 asset 水位字段仍合法（从未对齐）', () => {
    const parsed = SyncPrefsSchema.parse({ enabled: false })
    expect(parsed.assetLastPulledAt).toBeUndefined()
    expect(parsed.assetLastPushedAt).toBeUndefined()
  })

  it('createDefaultSyncPrefs 不含 asset 水位键', () => {
    const defaults = createDefaultSyncPrefs()
    expect(defaults).toEqual({ enabled: false })
    expect('assetLastPulledAt' in defaults).toBe(false)
    expect('assetLastPushedAt' in defaults).toBe(false)
  })
})
