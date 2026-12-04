import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/infrastructure/identity/worker-api-access-token', () => ({
  getWorkerApiAccessToken: vi.fn(async () => 'tok')
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: vi.fn(async () => null)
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
import { getDeviceSession } from '@/infrastructure/identity/device-session-service'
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
    vi.mocked(getDeviceSession).mockResolvedValue(null)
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

  it('匿名 device → compileBlockedReason=not_signed_in', async () => {
    vi.mocked(getWorkerApiAccessToken).mockResolvedValue('ydt_anonymous_token')
    vi.mocked(getDeviceSession).mockResolvedValue({
      deviceToken: 'ydt_anonymous_token',
      deviceId: '11111111-1111-4111-8111-111111111111',
      userId: '22222222-2222-4222-8222-222222222222',
      isAnonymous: true,
      createdAt: '2026-12-04T00:00:00.000Z'
    })
    const response = await buildDailyReviewForCurrentOwner()
    expect(response.ok).toBe(true)
    if (!response.ok) return
    expect(response.compileBlockedReason).toBe('not_signed_in')
  })

  it('已登录（非匿名）→ compileBlockedReason=null', async () => {
    vi.mocked(getWorkerApiAccessToken).mockResolvedValue('tok')
    vi.mocked(getDeviceSession).mockResolvedValue({
      deviceToken: 'tok',
      deviceId: '11111111-1111-4111-8111-111111111111',
      userId: '22222222-2222-4222-8222-222222222222',
      isAnonymous: false,
      createdAt: '2026-12-04T00:00:00.000Z'
    })
    const response = await buildDailyReviewForCurrentOwner()
    expect(response.ok).toBe(true)
    if (!response.ok) return
    expect(response.compileBlockedReason).toBeNull()
  })
})
