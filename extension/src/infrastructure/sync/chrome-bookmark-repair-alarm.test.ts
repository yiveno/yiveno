import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  CHROME_BOOKMARK_REPAIR_ALARM_NAME,
  CHROME_BOOKMARK_REPAIR_PERIOD_MINUTES,
  ensureChromeBookmarkRepairAlarm
} from '@/infrastructure/sync/chrome-bookmark-repair-alarm'

describe('ensureChromeBookmarkRepairAlarm', () => {
  beforeEach(() => {
    vi.stubGlobal('chrome', {
      alarms: {
        get: vi.fn(async () => undefined),
        create: vi.fn(async () => undefined),
        clear: vi.fn(async () => true)
      }
    })
  })

  it('关闭时清除闹钟', async () => {
    await ensureChromeBookmarkRepairAlarm(false)
    expect(chrome.alarms.clear).toHaveBeenCalledWith(CHROME_BOOKMARK_REPAIR_ALARM_NAME)
    expect(chrome.alarms.create).not.toHaveBeenCalled()
  })

  it('开启且无闹钟时挂每日周期', async () => {
    await ensureChromeBookmarkRepairAlarm(true)
    expect(chrome.alarms.get).toHaveBeenCalledWith(CHROME_BOOKMARK_REPAIR_ALARM_NAME)
    expect(chrome.alarms.create).toHaveBeenCalledWith(CHROME_BOOKMARK_REPAIR_ALARM_NAME, {
      periodInMinutes: CHROME_BOOKMARK_REPAIR_PERIOD_MINUTES
    })
    expect(chrome.alarms.clear).not.toHaveBeenCalled()
  })

  it('已存在且周期一致时不重建', async () => {
    vi.mocked(chrome.alarms.get).mockImplementation(
      async () =>
        ({
          name: CHROME_BOOKMARK_REPAIR_ALARM_NAME,
          periodInMinutes: CHROME_BOOKMARK_REPAIR_PERIOD_MINUTES,
          scheduledTime: Date.now() + 60_000
        }) as chrome.alarms.Alarm
    )

    await ensureChromeBookmarkRepairAlarm(true)

    expect(chrome.alarms.create).not.toHaveBeenCalled()
  })

  it('周期不一致时重建', async () => {
    vi.mocked(chrome.alarms.get).mockImplementation(
      async () =>
        ({
          name: CHROME_BOOKMARK_REPAIR_ALARM_NAME,
          periodInMinutes: 60,
          scheduledTime: Date.now() + 60_000
        }) as chrome.alarms.Alarm
    )

    await ensureChromeBookmarkRepairAlarm(true)

    expect(chrome.alarms.create).toHaveBeenCalledWith(CHROME_BOOKMARK_REPAIR_ALARM_NAME, {
      periodInMinutes: CHROME_BOOKMARK_REPAIR_PERIOD_MINUTES
    })
  })
})
