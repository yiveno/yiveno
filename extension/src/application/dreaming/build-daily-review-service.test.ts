import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: vi.fn(async () => 'tok')
}))

vi.mock('@/infrastructure/settings/user-settings-service', () => ({
  getUserSettings: vi.fn(async () => ({ aiFeaturesEnabled: true }))
}))

vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getCurrentOwnerId: vi.fn(async () => '11111111-1111-4111-8111-111111111111')
}))

vi.mock('@/infrastructure/indexeddb/memory-notes-repository', () => ({
  memoryNotesRepository: {
    listByOwnerUpdated: vi.fn(async () => []),
    countByOwner: vi.fn(async () => 0)
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-link-status-repository', () => ({
  memoryLinkStatusRepository: {
    listByOwner: vi.fn(async () => [])
  }
}))

vi.mock('@/infrastructure/indexeddb/memory-item-repository', () => ({
  memoryItemRepository: {
    getManyByIds: vi.fn(async () => [])
  }
}))

import { buildDailyReviewForCurrentOwner } from '@/application/dreaming/build-daily-review-service'
import { getWorkerApiAccessToken } from '@/infrastructure/identity/worker-api-access-token'
import { getUserSettings } from '@/infrastructure/settings/user-settings-service'
import { memoryNotesRepository } from '@/infrastructure/indexeddb/memory-notes-repository'

describe('buildDailyReviewForCurrentOwner', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getUserSettings).mockResolvedValue({
      aiFeaturesEnabled: true
    } as Awaited<ReturnType<typeof getUserSettings>>)
    vi.mocked(getWorkerApiAccessToken).mockResolvedValue('tok')
    vi.mocked(memoryNotesRepository.listByOwnerUpdated).mockResolvedValue([])
    vi.mocked(memoryNotesRepository.countByOwner).mockResolvedValue(0)
  })

  it('未登录 → compileBlockedReason=not_signed_in', async () => {
    vi.mocked(getWorkerApiAccessToken).mockResolvedValue(null)
    const response = await buildDailyReviewForCurrentOwner()
    expect(response.ok).toBe(true)
    if (!response.ok) return
    expect(response.totalNotes).toBe(0)
    expect(response.compileBlockedReason).toBe('not_signed_in')
  })

  it('已登录（有 Worker token）→ compileBlockedReason=null', async () => {
    vi.mocked(getWorkerApiAccessToken).mockResolvedValue('tok')
    const response = await buildDailyReviewForCurrentOwner()
    expect(response.ok).toBe(true)
    if (!response.ok) return
    expect(response.compileBlockedReason).toBeNull()
  })
})
