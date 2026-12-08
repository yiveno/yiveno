/**
 * 死链 hint：按候选 id 点查，口径与全表 listByOwner 过滤一致。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getCurrentOwnerIdMock, getManyBySourcesMock, listByOwnerMock } = vi.hoisted(() => ({
  getCurrentOwnerIdMock: vi.fn(),
  getManyBySourcesMock: vi.fn(),
  listByOwnerMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getCurrentOwnerId: getCurrentOwnerIdMock
}))

vi.mock('@/infrastructure/indexeddb/memory-link-status-repository', () => ({
  memoryLinkStatusRepository: {
    getManyBySources: getManyBySourcesMock,
    listByOwner: listByOwnerMock
  }
}))

import { loadLinkStatusHintsByItemIds } from '@/application/recall/load-link-status-hints'

const OWNER = '00000000-0000-4000-8000-000000000001'
const ID_A = '11111111-1111-4111-8111-111111111111'
const ID_B = '22222222-2222-4222-8222-222222222222'
const ID_C = '33333333-3333-4333-8333-333333333333'

describe('loadLinkStatusHintsByItemIds', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getCurrentOwnerIdMock.mockResolvedValue(OWNER)
  })

  it('空 id 列表不读库', async () => {
    const map = await loadLinkStatusHintsByItemIds([])
    expect(map.size).toBe(0)
    expect(getManyBySourcesMock).not.toHaveBeenCalled()
  })

  it('点查结果与全表口径一致（仅候选 id 有行）', async () => {
    const rowA = {
      id: `${OWNER}\0${ID_A}`,
      ownerId: OWNER,
      sourceMemoryItemId: ID_A,
      linkStatus: 'stale' as const,
      lastCheckedAt: '2026-12-01T00:00:00.000Z',
      consecutiveFailures: 3,
      firstStaleAt: '2026-11-01T00:00:00.000Z'
    }
    const rowB = {
      id: `${OWNER}\0${ID_B}`,
      ownerId: OWNER,
      sourceMemoryItemId: ID_B,
      linkStatus: 'ok' as const,
      lastCheckedAt: '2026-12-01T00:00:00.000Z',
      consecutiveFailures: 0
    }
    // 全表还会有无关 ID_C；点查只传 A/B
    listByOwnerMock.mockResolvedValue([
      rowA,
      rowB,
      { ...rowA, sourceMemoryItemId: ID_C, id: `${OWNER}\0${ID_C}` }
    ])
    getManyBySourcesMock.mockResolvedValue([rowA, rowB])

    const point = await loadLinkStatusHintsByItemIds([ID_A, ID_B])
    expect(getManyBySourcesMock).toHaveBeenCalledWith(OWNER, [ID_A, ID_B])
    expect(listByOwnerMock).not.toHaveBeenCalled()

    expect(point.get(ID_A)).toEqual({
      linkStatus: 'stale',
      consecutiveFailures: 3,
      firstStaleAt: '2026-11-01T00:00:00.000Z'
    })
    expect(point.get(ID_B)).toEqual({
      linkStatus: 'ok',
      consecutiveFailures: 0
    })
    expect(point.has(ID_C)).toBe(false)
  })

  it('读库失败 fail-open 空 map', async () => {
    getManyBySourcesMock.mockRejectedValue(new Error('idb_gone'))
    const map = await loadLinkStatusHintsByItemIds([ID_A])
    expect(map.size).toBe(0)
  })
})
