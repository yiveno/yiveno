/**
 * 搜索态分块删除：恒 offset 0 重扫回归（450 命中全选删全集）。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const searchVaultByOmniboxKeywordMock = vi.hoisted(() => vi.fn())

vi.mock('@/application/vault/vault-keyword-search', () => ({
  searchVaultByOmniboxKeyword: (...args: unknown[]) => searchVaultByOmniboxKeywordMock(...args)
}))

vi.mock('@/infrastructure/storage/memory-vault-revision-storage', () => ({
  getMemoryVaultRevision: vi.fn(async () => 1)
}))

import {
  VAULT_BATCH_SCAN_DEFAULT_CHUNK,
  collectVaultBatchSearchIdsByDestructiveRescan,
  listNextVaultBatchSelectionIdChunk,
  type VaultBatchScanSelection
} from '@/application/vault/vault-batch-selection-scan'

type LiveItem = {
  id: string
  type: 'text_excerpt'
  savedAt: string
  createdAt: string
}

function buildLiveHits(count: number, capturedAt: string): LiveItem[] {
  return Array.from({ length: count }, (_, index) => {
    const id = `hit-${String(index + 1).padStart(4, '0')}`
    return {
      id,
      type: 'text_excerpt' as const,
      savedAt: capturedAt,
      createdAt: capturedAt
    }
  })
}

describe('vault-batch-selection-scan 搜索破坏性分块', () => {
  const capturedAt = '2027-01-02T05:00:00.000Z'
  const selection: VaultBatchScanSelection = {
    filter: { filter: 'text_excerpt', query: 'needle', sort: 'newest' },
    excludedIds: [],
    snapshot: { vaultRevision: 1, capturedAt }
  }

  let live: LiveItem[]

  beforeEach(() => {
    live = buildLiveHits(450, capturedAt)
    searchVaultByOmniboxKeywordMock.mockReset()
    searchVaultByOmniboxKeywordMock.mockImplementation(
      async (input: { limit?: number; offset?: number }) => {
        const offset = Math.max(0, input.offset ?? 0)
        const limit = Math.max(1, input.limit ?? 200)
        const items = live.slice(offset, offset + limit)
        return { items, total: live.length }
      }
    )
  })

  it('推进 searchOffset 会跳删：450 命中只扫到 250（旧 bug 形态）', async () => {
    const collected: string[] = []
    let searchOffset = 0
    while (true) {
      const page = await listNextVaultBatchSelectionIdChunk({
        selection,
        searchOffset,
        limit: VAULT_BATCH_SCAN_DEFAULT_CHUNK
        // 故意不设 destructiveSearchRescan → 模拟旧推进 offset
      })
      if (page.ids.length === 0) {
        break
      }
      collected.push(...page.ids)
      const removed = new Set(page.ids)
      live = live.filter(item => !removed.has(item.id))
      if (!page.hasMore || page.searchOffset == null) {
        break
      }
      searchOffset = page.searchOffset
    }
    expect(collected).toHaveLength(250)
    expect(live).toHaveLength(200)
  })

  it('destructiveSearchRescan 恒 offset 0：450 命中全选删零留存', async () => {
    const collected = await collectVaultBatchSearchIdsByDestructiveRescan(selection, {
      limit: VAULT_BATCH_SCAN_DEFAULT_CHUNK,
      afterChunk: ids => {
        const removed = new Set(ids)
        live = live.filter(item => !removed.has(item.id))
      }
    })
    expect(collected).toHaveLength(450)
    expect(new Set(collected).size).toBe(450)
    expect(live).toHaveLength(0)
    // 分块形态：200 / 200 / 50
    expect(collected.slice(0, 200)).toEqual(
      Array.from({ length: 200 }, (_, i) => `hit-${String(i + 1).padStart(4, '0')}`)
    )
    expect(collected.slice(200, 400)).toEqual(
      Array.from({ length: 200 }, (_, i) => `hit-${String(i + 201).padStart(4, '0')}`)
    )
    expect(collected.slice(400)).toEqual(
      Array.from({ length: 50 }, (_, i) => `hit-${String(i + 401).padStart(4, '0')}`)
    )
  })
})
