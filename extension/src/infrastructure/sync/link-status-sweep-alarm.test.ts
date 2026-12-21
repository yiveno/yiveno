/**
 * 独立死链巡检闹钟 · 开关门禁 + I1 周期守卫。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  LINK_STATUS_SWEEP_ALARM_NAME,
  LINK_STATUS_SWEEP_ALARM_PERIOD_MINUTES,
  ensureLinkStatusSweepAlarm
} from '@/infrastructure/sync/link-status-sweep-alarm'

type AlarmsGet = (name: string) => Promise<chrome.alarms.Alarm | undefined>

describe('ensureLinkStatusSweepAlarm', () => {
  const getMock = vi.fn<AlarmsGet>()
  const create = vi.fn(async () => undefined)
  const clear = vi.fn(async () => true)

  beforeEach(() => {
    vi.clearAllMocks()
    getMock.mockResolvedValue(undefined)
    vi.stubGlobal('chrome', {
      alarms: { get: getMock, create, clear }
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('开关关：清除闹钟（不挂空跑）', async () => {
    await ensureLinkStatusSweepAlarm(false)
    expect(clear).toHaveBeenCalledWith(LINK_STATUS_SWEEP_ALARM_NAME)
    expect(create).not.toHaveBeenCalled()
  })

  it('开关开且无闹钟：创建独立周期闹钟 10080', async () => {
    await ensureLinkStatusSweepAlarm(true)
    expect(create).toHaveBeenCalledWith(LINK_STATUS_SWEEP_ALARM_NAME, {
      periodInMinutes: LINK_STATUS_SWEEP_ALARM_PERIOD_MINUTES
    })
    expect(LINK_STATUS_SWEEP_ALARM_PERIOD_MINUTES).toBe(10080)
    expect(clear).not.toHaveBeenCalled()
  })

  it('已存在且周期一致时不调用 create', async () => {
    getMock.mockResolvedValue({
      name: LINK_STATUS_SWEEP_ALARM_NAME,
      scheduledTime: Date.now() + 60_000,
      periodInMinutes: LINK_STATUS_SWEEP_ALARM_PERIOD_MINUTES,
      persistAcrossSessions: true
    })
    await ensureLinkStatusSweepAlarm(true)
    expect(create).not.toHaveBeenCalled()
  })

  it('周期不符时重建', async () => {
    getMock.mockResolvedValue({
      name: LINK_STATUS_SWEEP_ALARM_NAME,
      scheduledTime: Date.now() + 60_000,
      periodInMinutes: 60,
      persistAcrossSessions: true
    })
    await ensureLinkStatusSweepAlarm(true)
    expect(create).toHaveBeenCalledWith(LINK_STATUS_SWEEP_ALARM_NAME, {
      periodInMinutes: LINK_STATUS_SWEEP_ALARM_PERIOD_MINUTES
    })
  })

  it('连续两次 ensure(true)：第二次不 create', async () => {
    getMock.mockResolvedValueOnce(undefined).mockResolvedValue({
      name: LINK_STATUS_SWEEP_ALARM_NAME,
      scheduledTime: Date.now() + 60_000,
      periodInMinutes: LINK_STATUS_SWEEP_ALARM_PERIOD_MINUTES,
      persistAcrossSessions: true
    })
    await ensureLinkStatusSweepAlarm(true)
    await ensureLinkStatusSweepAlarm(true)
    expect(create).toHaveBeenCalledTimes(1)
  })
})
