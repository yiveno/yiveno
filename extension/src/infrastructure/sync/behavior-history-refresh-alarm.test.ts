/**
 * 浏览习惯每日刷新闹钟 · 开关门禁 + I1 周期守卫。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  BEHAVIOR_HISTORY_REFRESH_ALARM_NAME,
  BEHAVIOR_HISTORY_REFRESH_PERIOD_MINUTES,
  ensureBehaviorHistoryRefreshAlarm
} from '@/infrastructure/sync/behavior-history-refresh-alarm'

type AlarmsGet = (name: string) => Promise<chrome.alarms.Alarm | undefined>

describe('ensureBehaviorHistoryRefreshAlarm', () => {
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
    await ensureBehaviorHistoryRefreshAlarm(false)
    expect(clear).toHaveBeenCalledWith(BEHAVIOR_HISTORY_REFRESH_ALARM_NAME)
    expect(create).not.toHaveBeenCalled()
  })

  it('开关开且无闹钟：创建独立周期闹钟 1440', async () => {
    await ensureBehaviorHistoryRefreshAlarm(true)
    expect(create).toHaveBeenCalledWith(BEHAVIOR_HISTORY_REFRESH_ALARM_NAME, {
      periodInMinutes: BEHAVIOR_HISTORY_REFRESH_PERIOD_MINUTES
    })
    expect(BEHAVIOR_HISTORY_REFRESH_PERIOD_MINUTES).toBe(1440)
    expect(clear).not.toHaveBeenCalled()
  })

  it('已存在且周期一致时不调用 create', async () => {
    getMock.mockResolvedValue({
      name: BEHAVIOR_HISTORY_REFRESH_ALARM_NAME,
      scheduledTime: Date.now() + 60_000,
      periodInMinutes: BEHAVIOR_HISTORY_REFRESH_PERIOD_MINUTES,
      persistAcrossSessions: true
    })
    await ensureBehaviorHistoryRefreshAlarm(true)
    expect(create).not.toHaveBeenCalled()
  })

  it('周期不符时重建', async () => {
    getMock.mockResolvedValue({
      name: BEHAVIOR_HISTORY_REFRESH_ALARM_NAME,
      scheduledTime: Date.now() + 60_000,
      periodInMinutes: 60,
      persistAcrossSessions: true
    })
    await ensureBehaviorHistoryRefreshAlarm(true)
    expect(create).toHaveBeenCalledWith(BEHAVIOR_HISTORY_REFRESH_ALARM_NAME, {
      periodInMinutes: BEHAVIOR_HISTORY_REFRESH_PERIOD_MINUTES
    })
  })

  it('连续两次 ensure(true)：第二次不 create', async () => {
    getMock.mockResolvedValueOnce(undefined).mockResolvedValue({
      name: BEHAVIOR_HISTORY_REFRESH_ALARM_NAME,
      scheduledTime: Date.now() + 60_000,
      periodInMinutes: BEHAVIOR_HISTORY_REFRESH_PERIOD_MINUTES,
      persistAcrossSessions: true
    })
    await ensureBehaviorHistoryRefreshAlarm(true)
    await ensureBehaviorHistoryRefreshAlarm(true)
    expect(create).toHaveBeenCalledTimes(1)
  })
})
