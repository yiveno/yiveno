/**
 * 死链 hint：点查 / 大批量回退 / 空表。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getCurrentOwnerIdMock, getManyBySourcesMock, listByOwnerMock, countAllMock } = vi.hoisted(
  () => ({
    getCurrentOwnerIdMock: vi.fn(),
    getManyBySourcesMock: vi.fn(),
    listByOwnerMock: vi.fn(),
    countAllMock: vi.fn()
  })
)

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getCurrentOwnerId: getCurrentOwnerIdMock
}))

vi.mock('@/infrastructure/indexeddb/memory-link-status-repository', () => ({
  MEMORY_LINK_STATUS_POINT_LOOKUP_ID_CAP: 256,
  memoryLinkStatusRepository: {
    getManyBySources: getManyBySourcesMock,
    listByOwner: listByOwnerMock,
    countAll: countAllMock
  }
}))

import { loadLinkStatusHintsByItemIds } from '@/application/recall/load-link-status-hints'

const OWNER = '00000000-0000-4000-8000-000000000001'
const ID_A = '11111111-1111-4111-8111-111111111111'
const ID_B = '22222222-2222-4222-8222-222222222222'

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

  it('小批量点查：preferFullScan=false', async () => {
    getManyBySourcesMock.mockResolvedValue([
      {
        id: `${OWNER}\0${ID_A}`,
        ownerId: OWNER,
        sourceMemoryItemId: ID_A,
        linkStatus: 'ok',
        lastCheckedAt: '2026-12-01T00:00:00.000Z',
        consecutiveFailures: 0
      }
    ])
    const map = await loadLinkStatusHintsByItemIds([ID_A, ID_B])
    expect(getManyBySourcesMock).toHaveBeenCalledWith(OWNER, [ID_A, ID_B], {
      preferFullScan: false
    })
    expect(map.get(ID_A)?.linkStatus).toBe('ok')
  })

  it('scan 来源或超 cap → preferFullScan', async () => {
    getManyBySourcesMock.mockResolvedValue([])
    await loadLinkStatusHintsByItemIds([ID_A], { candidateSource: 'scan' })
    expect(getManyBySourcesMock).toHaveBeenCalledWith(OWNER, [ID_A], {
      preferFullScan: true
    })

    const many = Array.from(
      { length: 300 },
      (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`
    )
    await loadLinkStatusHintsByItemIds(many)
    expect(getManyBySourcesMock).toHaveBeenLastCalledWith(OWNER, many, {
      preferFullScan: true
    })
  })

  it('读库失败 fail-open 空 map', async () => {
    getManyBySourcesMock.mockRejectedValue(new Error('idb_gone'))
    const map = await loadLinkStatusHintsByItemIds([ID_A])
    expect(map.size).toBe(0)
  })
})
