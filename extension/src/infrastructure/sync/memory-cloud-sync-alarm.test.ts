import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

import {
  MEMORY_CLOUD_SYNC_ALARM_NAME,
  MEMORY_CLOUD_SYNC_PERIOD_MINUTES,
  ensureMemoryCloudSyncAlarm
} from '@/infrastructure/sync/memory-cloud-sync-alarm'

type AlarmsGet = (name: string) => Promise<chrome.alarms.Alarm | undefined>

describe('ensureMemoryCloudSyncAlarm', () => {
  const getMock = vi.fn<AlarmsGet>()
  const createMock = vi.fn(async () => undefined)
  const clearMock = vi.fn(async () => true)

  beforeEach(() => {
    getMock.mockReset()
    createMock.mockReset()
    clearMock.mockReset()
    getMock.mockResolvedValue(undefined)
    vi.stubGlobal('chrome', {
      alarms: {
        get: getMock,
        create: createMock,
        clear: clearMock
      }
    })
  })

  it('enabled=false 时清除闹钟', async () => {
    await ensureMemoryCloudSyncAlarm(false)
    expect(clearMock).toHaveBeenCalledWith(MEMORY_CLOUD_SYNC_ALARM_NAME)
    expect(createMock).not.toHaveBeenCalled()
  })

  it('闹钟缺失时 create', async () => {
    getMock.mockResolvedValue(undefined)
    await ensureMemoryCloudSyncAlarm(true)
    expect(createMock).toHaveBeenCalledWith(MEMORY_CLOUD_SYNC_ALARM_NAME, {
      periodInMinutes: MEMORY_CLOUD_SYNC_PERIOD_MINUTES
    })
    expect(clearMock).not.toHaveBeenCalled()
  })

  it('已存在且周期一致时不调用 create', async () => {
    getMock.mockResolvedValue({
      name: MEMORY_CLOUD_SYNC_ALARM_NAME,
      scheduledTime: Date.now() + 60_000,
      periodInMinutes: MEMORY_CLOUD_SYNC_PERIOD_MINUTES,
      persistAcrossSessions: true
    })
    await ensureMemoryCloudSyncAlarm(true)
    expect(createMock).not.toHaveBeenCalled()
    expect(clearMock).not.toHaveBeenCalled()
  })

  it('周期不符时重建', async () => {
    getMock.mockResolvedValue({
      name: MEMORY_CLOUD_SYNC_ALARM_NAME,
      scheduledTime: Date.now() + 60_000,
      periodInMinutes: 1,
      persistAcrossSessions: true
    })
    await ensureMemoryCloudSyncAlarm(true)
    expect(createMock).toHaveBeenCalledWith(MEMORY_CLOUD_SYNC_ALARM_NAME, {
      periodInMinutes: MEMORY_CLOUD_SYNC_PERIOD_MINUTES
    })
  })

  it('连续两次 ensure(true)：第二次不 create（SW 冷启动对齐幂等）', async () => {
    getMock.mockResolvedValueOnce(undefined).mockResolvedValue({
      name: MEMORY_CLOUD_SYNC_ALARM_NAME,
      scheduledTime: Date.now() + 60_000,
      periodInMinutes: MEMORY_CLOUD_SYNC_PERIOD_MINUTES,
      persistAcrossSessions: true
    })
    await ensureMemoryCloudSyncAlarm(true)
    await ensureMemoryCloudSyncAlarm(true)
    expect(createMock).toHaveBeenCalledTimes(1)
  })
})
