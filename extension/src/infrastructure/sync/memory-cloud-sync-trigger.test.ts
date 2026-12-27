/**
 * T4：摘录防抖 / 启动 catch-up / online / 同步关闭零触发。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const {
  getSyncPrefsMock,
  getAccountBindingMock,
  isProActiveFromSnapshotMock,
  getPrivacyPrefsMock,
  getSyncRuntimeMock
} = vi.hoisted(() => ({
  getSyncPrefsMock: vi.fn(),
  getAccountBindingMock: vi.fn(),
  isProActiveFromSnapshotMock: vi.fn(),
  getPrivacyPrefsMock: vi.fn(),
  getSyncRuntimeMock: vi.fn()
}))

vi.mock('@/infrastructure/identity/sync-prefs-service', () => ({
  getSyncPrefs: getSyncPrefsMock
}))
vi.mock('@/infrastructure/identity/local-profile-service', () => ({
  getAccountBinding: getAccountBindingMock
}))
vi.mock('@/infrastructure/identity/subscription-service', () => ({
  isProActiveFromSnapshot: isProActiveFromSnapshotMock
}))
vi.mock('@/infrastructure/identity/privacy-prefs-service', () => ({
  getPrivacyPrefs: getPrivacyPrefsMock
}))
vi.mock('@/infrastructure/identity/sync-runtime-service', () => ({
  getSyncRuntime: getSyncRuntimeMock
}))
vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import {
  MEMORY_SYNC_CATCHUP_AFTER_MS,
  MEMORY_SYNC_EXCERPT_WRITE_DEBOUNCE_MS,
  maybeCatchUpIncrementalOnStartup,
  resetMemoryCloudSyncTriggerForTests,
  scheduleDebouncedExcerptCloudSync,
  scheduleIncrementalOnBrowserOnline,
  setMemoryCloudSyncIncrementalRunner
} from '@/infrastructure/sync/memory-cloud-sync-trigger'

describe('memory-cloud-sync-trigger', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    resetMemoryCloudSyncTriggerForTests()
    getSyncPrefsMock.mockResolvedValue({ enabled: true })
    getAccountBindingMock.mockResolvedValue({
      accountId: '22222222-2222-4222-8222-222222222222',
      boundAt: '2026-01-01T00:00:00.000Z'
    })
    isProActiveFromSnapshotMock.mockResolvedValue(true)
    getPrivacyPrefsMock.mockResolvedValue({ noticeAckedVersion: 6 })
    getSyncRuntimeMock.mockResolvedValue({ state: 'idle' })
  })

  afterEach(() => {
    resetMemoryCloudSyncTriggerForTests()
    vi.useRealTimers()
  })

  it('T4：连续多次摘录写 → 防抖后恰一次 runner', async () => {
    const runner = vi.fn(async () => ({ ok: true }))
    setMemoryCloudSyncIncrementalRunner(runner)

    scheduleDebouncedExcerptCloudSync()
    scheduleDebouncedExcerptCloudSync()
    scheduleDebouncedExcerptCloudSync()
    expect(runner).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(MEMORY_SYNC_EXCERPT_WRITE_DEBOUNCE_MS)
    expect(runner).toHaveBeenCalledTimes(1)
  })

  it('T4：同步关闭 → 防抖到期零网络（runner 不调）', async () => {
    getSyncPrefsMock.mockResolvedValue({ enabled: false })
    const runner = vi.fn(async () => ({ ok: true }))
    setMemoryCloudSyncIncrementalRunner(runner)

    scheduleDebouncedExcerptCloudSync()
    await vi.advanceTimersByTimeAsync(MEMORY_SYNC_EXCERPT_WRITE_DEBOUNCE_MS)
    expect(runner).not.toHaveBeenCalled()
  })

  it('T4：启动 catch-up 仅超期触发', async () => {
    const runner = vi.fn(async () => ({ ok: true }))
    setMemoryCloudSyncIncrementalRunner(runner)
    const nowMs = Date.parse('2026-06-01T12:00:00.000Z')

    getSyncRuntimeMock.mockResolvedValue({
      state: 'idle',
      lastCompletedAt: new Date(nowMs - MEMORY_SYNC_CATCHUP_AFTER_MS + 1000).toISOString()
    })
    await expect(maybeCatchUpIncrementalOnStartup(nowMs)).resolves.toBe(false)
    expect(runner).not.toHaveBeenCalled()

    getSyncRuntimeMock.mockResolvedValue({
      state: 'idle',
      lastCompletedAt: new Date(nowMs - MEMORY_SYNC_CATCHUP_AFTER_MS - 1000).toISOString()
    })
    await expect(maybeCatchUpIncrementalOnStartup(nowMs)).resolves.toBe(true)
    await vi.runAllTimersAsync()
    expect(runner).toHaveBeenCalledTimes(1)
  })

  it('T4：online 恢复触发；同步关闭零触发', async () => {
    const runner = vi.fn(async () => ({ ok: true }))
    setMemoryCloudSyncIncrementalRunner(runner)
    scheduleIncrementalOnBrowserOnline()
    await vi.waitFor(() => {
      expect(runner).toHaveBeenCalledTimes(1)
    })

    runner.mockClear()
    getSyncPrefsMock.mockResolvedValue({ enabled: false })
    scheduleIncrementalOnBrowserOnline()
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
    expect(runner).not.toHaveBeenCalled()
  })

  it('T4：退避未到期 → 零触发', async () => {
    const nowMs = Date.parse('2026-01-01T00:00:00.000Z')
    getSyncPrefsMock.mockResolvedValue({
      enabled: true,
      pushBackoff: {
        nextRetryAt: new Date(nowMs + 60_000).toISOString(),
        attemptCount: 1
      }
    })
    const runner = vi.fn(async () => ({ ok: true }))
    setMemoryCloudSyncIncrementalRunner(runner)
    // canTrigger 用 Date.now()；fake timers 下钉死 now
    vi.setSystemTime(nowMs)
    scheduleIncrementalOnBrowserOnline()
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()
    expect(runner).not.toHaveBeenCalled()
  })

  it('无 runner 时防抖挂起；setRunner 后 flush 不丢同步', async () => {
    scheduleDebouncedExcerptCloudSync()
    await vi.advanceTimersByTimeAsync(MEMORY_SYNC_EXCERPT_WRITE_DEBOUNCE_MS)

    const runner = vi.fn(async () => ({ ok: true }))
    setMemoryCloudSyncIncrementalRunner(runner)
    await vi.waitFor(() => {
      expect(runner).toHaveBeenCalledTimes(1)
    })
  })

  it('无 runner 时 online 挂起；setRunner 后 flush', async () => {
    scheduleIncrementalOnBrowserOnline()
    await Promise.resolve()
    await Promise.resolve()

    const runner = vi.fn(async () => ({ ok: true }))
    setMemoryCloudSyncIncrementalRunner(runner)
    await vi.waitFor(() => {
      expect(runner).toHaveBeenCalledTimes(1)
    })
  })
})
