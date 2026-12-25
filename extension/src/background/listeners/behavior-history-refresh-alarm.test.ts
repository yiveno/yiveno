import { beforeEach, describe, expect, it, vi } from 'vitest'

const ensureBackgroundBootstrappedMock = vi.hoisted(() => vi.fn(async () => undefined))
const importBehaviorHistoryMock = vi.hoisted(() =>
  vi.fn(async () => ({
    status: 'completed' as const,
    importedCount: 0,
    skippedCount: 0,
    scannedCount: 0,
    startedAt: '2026-12-01T00:00:00.000Z',
    completedAt: '2026-12-01T00:01:00.000Z'
  }))
)
const ensureBehaviorHistoryRefreshAlarmMock = vi.hoisted(() => vi.fn(async () => undefined))
const getBehaviorHistorySwitchStatusMock = vi.hoisted(() =>
  vi.fn(
    async (): Promise<{
      enabled: boolean
      intent: boolean
      permissionGranted: boolean
      statsCount: number
      state: {
        status: 'completed'
        importedCount: number
        skippedCount: number
        startedAt: string
        completedAt: string
      } | null
    }> => ({
      enabled: true,
      intent: true,
      permissionGranted: true,
      statsCount: 0,
      state: {
        status: 'completed',
        importedCount: 0,
        skippedCount: 0,
        startedAt: '2026-12-01T00:00:00.000Z',
        completedAt: new Date().toISOString()
      }
    })
  )
)

vi.mock('@/background/bootstrap-ready', () => ({
  ensureBackgroundBootstrapped: ensureBackgroundBootstrappedMock
}))

vi.mock('@/application/behavior/import-behavior-history-service', () => ({
  getBehaviorHistorySwitchStatus: getBehaviorHistorySwitchStatusMock,
  importBehaviorHistory: importBehaviorHistoryMock
}))

vi.mock('@/infrastructure/sync/behavior-history-refresh-alarm', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@/infrastructure/sync/behavior-history-refresh-alarm')>()
  return {
    ...actual,
    ensureBehaviorHistoryRefreshAlarm: ensureBehaviorHistoryRefreshAlarmMock
  }
})

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import { BEHAVIOR_HISTORY_REFRESH_ALARM_NAME } from '@/infrastructure/sync/behavior-history-refresh-alarm'
import {
  armBehaviorHistoryRefreshOnBootstrap,
  isBehaviorHistoryRefreshAlarmListenerRegistered,
  registerBehaviorHistoryRefreshAlarmListener,
  resetBehaviorHistoryRefreshAlarmListenerForTests
} from '@/background/listeners/behavior-history-refresh-alarm'

describe('behavior-history-refresh-alarm listener', () => {
  beforeEach(() => {
    resetBehaviorHistoryRefreshAlarmListenerForTests()
    vi.clearAllMocks()
    getBehaviorHistorySwitchStatusMock.mockResolvedValue({
      enabled: true,
      intent: true,
      permissionGranted: true,
      statsCount: 0,
      state: {
        status: 'completed',
        importedCount: 0,
        skippedCount: 0,
        startedAt: '2026-12-01T00:00:00.000Z',
        completedAt: new Date().toISOString()
      }
    })
    vi.stubGlobal('chrome', {
      alarms: {
        onAlarm: { addListener: vi.fn() },
        create: vi.fn(async () => undefined),
        clear: vi.fn(async () => undefined)
      }
    })
  })

  it('registerBehaviorHistoryRefreshAlarmListener 幂等注册 onAlarm', () => {
    registerBehaviorHistoryRefreshAlarmListener()
    registerBehaviorHistoryRefreshAlarmListener()

    expect(chrome.alarms.onAlarm.addListener).toHaveBeenCalledTimes(1)
    expect(isBehaviorHistoryRefreshAlarmListenerRegistered()).toBe(true)
  })

  it('P2-06：register 不挂闹钟；armBehaviorHistoryRefreshOnBootstrap 才挂', async () => {
    registerBehaviorHistoryRefreshAlarmListener()
    expect(ensureBehaviorHistoryRefreshAlarmMock).not.toHaveBeenCalled()
    expect(importBehaviorHistoryMock).not.toHaveBeenCalled()

    getBehaviorHistorySwitchStatusMock.mockResolvedValueOnce({
      enabled: true,
      intent: true,
      permissionGranted: true,
      statsCount: 0,
      state: null
    })
    await armBehaviorHistoryRefreshOnBootstrap()
    expect(ensureBehaviorHistoryRefreshAlarmMock).toHaveBeenCalledWith(true)
    expect(importBehaviorHistoryMock).toHaveBeenCalled()
  })

  it('tick 时 enabled 为 false 清闹钟不导入', async () => {
    getBehaviorHistorySwitchStatusMock.mockResolvedValue({
      enabled: false,
      intent: false,
      permissionGranted: true,
      statsCount: 0,
      state: null
    })
    registerBehaviorHistoryRefreshAlarmListener()

    const onAlarm = (chrome.alarms.onAlarm.addListener as ReturnType<typeof vi.fn>).mock
      .calls[0]?.[0] as (alarm: chrome.alarms.Alarm) => void

    onAlarm({
      name: BEHAVIOR_HISTORY_REFRESH_ALARM_NAME,
      scheduledTime: Date.now(),
      periodInMinutes: 1440,
      persistAcrossSessions: true
    })

    await vi.waitFor(() => {
      expect(ensureBackgroundBootstrappedMock).toHaveBeenCalled()
      expect(ensureBehaviorHistoryRefreshAlarmMock).toHaveBeenCalledWith(false)
    })
    expect(importBehaviorHistoryMock).not.toHaveBeenCalled()
  })

  it('tick 时 enabled 为 true 时导入', async () => {
    registerBehaviorHistoryRefreshAlarmListener()

    const onAlarm = (chrome.alarms.onAlarm.addListener as ReturnType<typeof vi.fn>).mock
      .calls[0]?.[0] as (alarm: chrome.alarms.Alarm) => void

    onAlarm({
      name: BEHAVIOR_HISTORY_REFRESH_ALARM_NAME,
      scheduledTime: Date.now(),
      periodInMinutes: 1440,
      persistAcrossSessions: true
    })

    await vi.waitFor(() => {
      expect(ensureBackgroundBootstrappedMock).toHaveBeenCalled()
      expect(importBehaviorHistoryMock).toHaveBeenCalled()
    })
  })
})
