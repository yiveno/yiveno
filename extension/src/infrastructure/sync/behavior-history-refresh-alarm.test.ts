/**
 * 浏览习惯每日刷新闹钟 · 开关门禁。
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  BEHAVIOR_HISTORY_REFRESH_ALARM_NAME,
  BEHAVIOR_HISTORY_REFRESH_PERIOD_MINUTES,
  ensureBehaviorHistoryRefreshAlarm
} from '@/infrastructure/sync/behavior-history-refresh-alarm'

describe('ensureBehaviorHistoryRefreshAlarm', () => {
  const create = vi.fn(async () => undefined)
  const clear = vi.fn(async () => true)

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('chrome', {
      alarms: { create, clear }
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('开关开：创建独立周期闹钟 1440', async () => {
    await ensureBehaviorHistoryRefreshAlarm(true)
    expect(create).toHaveBeenCalledWith(BEHAVIOR_HISTORY_REFRESH_ALARM_NAME, {
      periodInMinutes: BEHAVIOR_HISTORY_REFRESH_PERIOD_MINUTES
    })
    expect(BEHAVIOR_HISTORY_REFRESH_PERIOD_MINUTES).toBe(1440)
    expect(clear).not.toHaveBeenCalled()
  })

  it('开关关：清除闹钟（不挂空跑）', async () => {
    await ensureBehaviorHistoryRefreshAlarm(false)
    expect(clear).toHaveBeenCalledWith(BEHAVIOR_HISTORY_REFRESH_ALARM_NAME)
    expect(create).not.toHaveBeenCalled()
  })
})
