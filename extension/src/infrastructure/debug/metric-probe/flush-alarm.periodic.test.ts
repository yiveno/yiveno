/**
 * 探针周期 flush 闹钟 · I1 守卫（one-shot when 调度另测豁免）。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  ensureProbePeriodicFlushAlarm,
  isProbeFlushAlarmName
} from '@/infrastructure/debug/metric-probe/flush-alarm'
import { PROBE_FLUSH_ALARM_NAME } from '@/infrastructure/debug/metric-probe/storage-keys'

type AlarmsGet = (name: string) => Promise<chrome.alarms.Alarm | undefined>

const PERIODIC_NAME = `${PROBE_FLUSH_ALARM_NAME}.periodic`
const PERIOD_MINUTES = 1

describe('ensureProbePeriodicFlushAlarm', () => {
  const getMock = vi.fn<AlarmsGet>()
  const create = vi.fn(async () => undefined)

  beforeEach(() => {
    vi.clearAllMocks()
    getMock.mockResolvedValue(undefined)
    vi.stubGlobal('chrome', {
      alarms: { get: getMock, create }
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('缺失时 create 周期 1', async () => {
    await ensureProbePeriodicFlushAlarm()
    expect(create).toHaveBeenCalledWith(PERIODIC_NAME, { periodInMinutes: PERIOD_MINUTES })
  })

  it('已存在且周期一致时不 create', async () => {
    getMock.mockResolvedValue({
      name: PERIODIC_NAME,
      scheduledTime: Date.now() + 30_000,
      periodInMinutes: PERIOD_MINUTES,
      persistAcrossSessions: true
    })
    await ensureProbePeriodicFlushAlarm()
    expect(create).not.toHaveBeenCalled()
  })

  it('周期不符时重建', async () => {
    getMock.mockResolvedValue({
      name: PERIODIC_NAME,
      scheduledTime: Date.now() + 30_000,
      periodInMinutes: 5,
      persistAcrossSessions: true
    })
    await ensureProbePeriodicFlushAlarm()
    expect(create).toHaveBeenCalledWith(PERIODIC_NAME, { periodInMinutes: PERIOD_MINUTES })
  })

  it('连续两次 ensure：第二次不 create', async () => {
    getMock.mockResolvedValueOnce(undefined).mockResolvedValue({
      name: PERIODIC_NAME,
      scheduledTime: Date.now() + 30_000,
      periodInMinutes: PERIOD_MINUTES,
      persistAcrossSessions: true
    })
    await ensureProbePeriodicFlushAlarm()
    await ensureProbePeriodicFlushAlarm()
    expect(create).toHaveBeenCalledTimes(1)
  })

  it('isProbeFlushAlarmName 识别周期名', () => {
    expect(isProbeFlushAlarmName(PERIODIC_NAME)).toBe(true)
  })
})
