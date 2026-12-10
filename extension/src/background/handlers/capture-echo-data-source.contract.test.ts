/**
 * 保存时回响数据源契约：候选仅已入库 Memory；零 getTree；合成伪条目永不成为 echo。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

const listAllActiveMock = vi.hoisted(() => vi.fn())
const getTreeMock = vi.hoisted(() => vi.fn())
const readChromeBookmarkTreeMock = vi.hoisted(() => vi.fn())

vi.mock('@/application/memory/memory-item-service', () => ({
  memoryItemService: {
    listAllActive: (...args: unknown[]) => listAllActiveMock(...args)
  }
}))

vi.mock('@/infrastructure/browser/chrome-bookmark-reader', () => ({
  readChromeBookmarkTree: (...args: unknown[]) => readChromeBookmarkTreeMock(...args)
}))

vi.mock('@/application/memory/bookmark-sync-alignment-cache', () => ({
  getBookmarkSyncAlignmentCached: vi.fn(async () => ({
    byChromeBookmarkId: new Map(),
    byUrl: new Map(),
    noteByMemoryId: new Map(),
    savedAtByMemoryId: new Map()
  }))
}))

vi.mock('@/infrastructure/storage/chrome-bookmark-delete-tombstone-storage', () => ({
  readChromeBookmarkDeleteTombstoneIds: vi.fn(async () => new Set())
}))

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string) => key
}))

vi.mock('@/infrastructure/settings/user-settings-service', () => ({
  getUserSettings: vi.fn(async () => ({ captureEchoEnabled: true }))
}))

vi.mock('@/infrastructure/storage/capture-echo-cooldown-storage', () => ({
  readCaptureEchoCooldownBag: vi.fn(async () => ({ byId: {} })),
  isCaptureEchoOnCooldown: vi.fn(() => false),
  markCaptureEchoCooldown: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import { handleResolveCaptureEcho } from '@/background/handlers/capture-echo-handler'
import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import {
  chromeBookmarkLeafToSyntheticMemoryItem,
  VAULT_SYNTHETIC_BOOKMARK_OWNER_ID
} from '@/core/memory/vault-asset-union'
import { resolveCaptureEcho } from '@/core/recall/resolve-capture-echo'

const OWNER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const PROFILE = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const NOW_MS = Date.parse('2026-12-10T00:00:00.000Z')
const OLD_ISO = '2020-01-01T00:00:00.000Z'
const SELECTED = 'attention economy retention habits'

function makeOldExcerpt() {
  return createTextExcerptMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    now: () => OLD_ISO,
    payload: {
      selectedText: 'different body text for excerpt payload',
      sourceUrl: 'https://example.com/old',
      pageTitle: 'Old note',
      domain: 'example.com'
    },
    clues: {
      note: SELECTED
    }
  })
}

describe('capture-echo 数据源契约', () => {
  beforeEach(() => {
    listAllActiveMock.mockReset()
    getTreeMock.mockReset()
    readChromeBookmarkTreeMock.mockReset()
    getTreeMock.mockImplementation(async () => {
      readChromeBookmarkTreeMock()
      return []
    })
    readChromeBookmarkTreeMock.mockImplementation(async () => {
      getTreeMock()
      return []
    })
    listAllActiveMock.mockResolvedValue([makeOldExcerpt()])
    vi.stubGlobal('chrome', {
      runtime: { getURL: (path: string) => `chrome-extension://id/${path}` },
      bookmarks: { getTree: getTreeMock }
    })
  })

  it('RESOLVE_CAPTURE_ECHO 路径不调用 getTree / readChromeBookmarkTree', async () => {
    const response = await handleResolveCaptureEcho({
      selectedText: `${SELECTED} enough`
    })
    expect(getTreeMock).toHaveBeenCalledTimes(0)
    expect(readChromeBookmarkTreeMock).toHaveBeenCalledTimes(0)
    expect(response.ok).toBe(true)
  })

  it('合成 ownerId 条目永不成为 echo（即使混入候选）', () => {
    const synthetic = chromeBookmarkLeafToSyntheticMemoryItem({
      chromeId: '99',
      title: SELECTED,
      url: 'https://example.com/syn',
      domain: 'example.com',
      // 缺 dateAdded 场景：叶子落成 epoch0，曾绕过 7 天窗
      savedAt: new Date(0).toISOString()
    })
    expect(synthetic.ownerId).toBe(VAULT_SYNTHETIC_BOOKMARK_OWNER_ID)

    const real = makeOldExcerpt()
    const hit = resolveCaptureEcho({
      selectedText: SELECTED,
      candidates: [synthetic, real],
      nowMs: NOW_MS
    })
    expect(hit).not.toBeNull()
    expect(hit?.item.ownerId).not.toBe(VAULT_SYNTHETIC_BOOKMARK_OWNER_ID)
    expect(hit?.item.id).toBe(real.id)
  })

  it('仅合成 + epoch0 savedAt → 无 echo（不绕过 7 天排除窗）', () => {
    const synthetic = chromeBookmarkLeafToSyntheticMemoryItem({
      chromeId: '88',
      title: SELECTED,
      url: 'https://example.com/syn2',
      domain: 'example.com',
      savedAt: new Date(0).toISOString()
    })
    const hit = resolveCaptureEcho({
      selectedText: SELECTED,
      candidates: [synthetic],
      nowMs: NOW_MS
    })
    expect(hit).toBeNull()
  })
})
