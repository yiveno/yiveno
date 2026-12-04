import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  DREAMING_ALARM_NAME,
  DREAMING_ALARM_PERIOD_MINUTES,
  ensureDreamingAlarm
} from '@/infrastructure/sync/dreaming-alarm'

type AlarmsGet = (name: string) => Promise<chrome.alarms.Alarm | undefined>

describe('ensureDreamingAlarm', () => {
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
    await ensureDreamingAlarm(false)
    expect(clearMock).toHaveBeenCalledWith(DREAMING_ALARM_NAME)
    expect(createMock).not.toHaveBeenCalled()
  })

  it('闹钟缺失时 create', async () => {
    getMock.mockResolvedValue(undefined)
    await ensureDreamingAlarm(true)
    expect(createMock).toHaveBeenCalledWith(DREAMING_ALARM_NAME, {
      periodInMinutes: DREAMING_ALARM_PERIOD_MINUTES
    })
    expect(clearMock).not.toHaveBeenCalled()
    expect(DREAMING_ALARM_PERIOD_MINUTES).toBe(30)
  })

  it('闹钟已存在且周期一致时不调用 create', async () => {
    getMock.mockResolvedValue({
      name: DREAMING_ALARM_NAME,
      scheduledTime: Date.now() + 60_000,
      periodInMinutes: DREAMING_ALARM_PERIOD_MINUTES,
      persistAcrossSessions: true
    })
    await ensureDreamingAlarm(true)
    expect(createMock).not.toHaveBeenCalled()
    expect(clearMock).not.toHaveBeenCalled()
  })

  it('周期不符时重建', async () => {
    getMock.mockResolvedValue({
      name: DREAMING_ALARM_NAME,
      scheduledTime: Date.now() + 60_000,
      periodInMinutes: 60,
      persistAcrossSessions: true
    })
    await ensureDreamingAlarm(true)
    expect(createMock).toHaveBeenCalledWith(DREAMING_ALARM_NAME, {
      periodInMinutes: DREAMING_ALARM_PERIOD_MINUTES
    })
  })
})
