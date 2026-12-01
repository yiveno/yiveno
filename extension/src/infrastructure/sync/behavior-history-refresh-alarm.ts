/**
 * 浏览习惯每日刷新闹钟（chrome.alarms）。
 * 独立闹钟；周期从创建时刻起计，无固定墙钟。
 */

import { logger } from '@/infrastructure/logging/logger'

/** 浏览习惯每日刷新闹钟名。 */
export const BEHAVIOR_HISTORY_REFRESH_ALARM_NAME = 'yiveno-behavior-history-refresh' as const

/** 刷新周期（分钟）= 24 小时。 */
export const BEHAVIOR_HISTORY_REFRESH_PERIOD_MINUTES = 1440 as const

/**
 * 按开关创建或清除每日刷新闹钟。
 * 开关关：清闹钟（不挂空跑）。
 */
export async function ensureBehaviorHistoryRefreshAlarm(enabled: boolean): Promise<void> {
  if (typeof chrome === 'undefined' || !chrome.alarms) {
    logger.warn('BehaviorImport', 'chrome.alarms 不可用，跳过浏览习惯刷新闹钟', { enabled })
    return
  }

  if (!enabled) {
    await chrome.alarms.clear(BEHAVIOR_HISTORY_REFRESH_ALARM_NAME)
    logger.info('BehaviorImport', '已清除浏览习惯刷新闹钟')
    return
  }

  await chrome.alarms.create(BEHAVIOR_HISTORY_REFRESH_ALARM_NAME, {
    periodInMinutes: BEHAVIOR_HISTORY_REFRESH_PERIOD_MINUTES
  })
  logger.info('BehaviorImport', '已挂载浏览习惯刷新闹钟', {
    periodInMinutes: BEHAVIOR_HISTORY_REFRESH_PERIOD_MINUTES,
    wallClock: 'none（自创建起每 1440 分钟）'
  })
}
