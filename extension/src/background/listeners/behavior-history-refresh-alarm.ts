/**
 * 注册浏览习惯每日刷新闹钟监听；启动时按有效开关挂/卸闹钟，必要时补一次刷新。
 */

import { ensureBackgroundBootstrapped } from '@/background/bootstrap-ready'
import {
  getBehaviorHistorySwitchStatus,
  importBehaviorHistory
} from '@/application/behavior/import-behavior-history-service'
import {
  BEHAVIOR_HISTORY_REFRESH_ALARM_NAME,
  BEHAVIOR_HISTORY_REFRESH_PERIOD_MINUTES,
  ensureBehaviorHistoryRefreshAlarm
} from '@/infrastructure/sync/behavior-history-refresh-alarm'
import { logger } from '@/infrastructure/logging/logger'

let registered = false

async function ensureBootstrapReady(): Promise<void> {
  await ensureBackgroundBootstrapped()
}

function shouldRefreshImmediately(
  state: { completedAt?: string | undefined } | null,
  nowMs: number
): boolean {
  if (state == null) {
    return true
  }
  const completedAt = state.completedAt
  if (!completedAt) {
    return true
  }
  const completedMs = Date.parse(completedAt)
  if (Number.isNaN(completedMs)) {
    return true
  }
  return nowMs - completedMs > BEHAVIOR_HISTORY_REFRESH_PERIOD_MINUTES * 60 * 1000
}

async function handleBehaviorHistoryRefreshAlarmTick(): Promise<void> {
  const status = await getBehaviorHistorySwitchStatus()
  if (!status.enabled) {
    logger.info('BehaviorImport', '浏览习惯刷新闹钟触发但开关已关，跳过且清除闹钟')
    await ensureBehaviorHistoryRefreshAlarm(false)
    return
  }
  const result = await importBehaviorHistory()
  logger.info('BehaviorImport', '定时 tick · 浏览习惯刷新', {
    status: result.status,
    importedCount: result.importedCount,
    scannedCount: result.scannedCount ?? null
  })
}

/** 注册 alarms.onAlarm；启动时按有效开关挂周期闹钟，必要时立即补刷新。 */
export function registerBehaviorHistoryRefreshAlarmListener(): void {
  if (registered) {
    return
  }
  if (typeof chrome === 'undefined' || !chrome.alarms) {
    logger.warn('BehaviorImport', '无法注册浏览习惯刷新闹钟：chrome.alarms 不可用')
    return
  }

  chrome.alarms.onAlarm.addListener(alarm => {
    if (alarm.name !== BEHAVIOR_HISTORY_REFRESH_ALARM_NAME) {
      return
    }
    void ensureBootstrapReady()
      .then(() => handleBehaviorHistoryRefreshAlarmTick())
      .catch(error => {
        logger.error('BehaviorImport', '定时浏览习惯刷新 tick 异常', error)
      })
  })

  registered = true
  logger.info('BehaviorImport', '浏览习惯刷新闹钟监听已注册')

  void getBehaviorHistorySwitchStatus()
    .then(async status => {
      await ensureBehaviorHistoryRefreshAlarm(status.enabled)
      if (status.enabled && shouldRefreshImmediately(status.state, Date.now())) {
        logger.info('BehaviorImport', '启动时补一次浏览习惯刷新')
        void importBehaviorHistory().catch(error => {
          logger.warn('BehaviorImport', '启动补刷新失败', error)
        })
      }
    })
    .catch(error => {
      logger.warn('BehaviorImport', '启动时挂载浏览习惯刷新闹钟失败', error)
    })
}

/** 当前是否已挂上闹钟监听（测试 / 诊断用）。 */
export function isBehaviorHistoryRefreshAlarmListenerRegistered(): boolean {
  return registered
}

/** 测试用：重置监听器注册状态。 */
export function resetBehaviorHistoryRefreshAlarmListenerForTests(): void {
  registered = false
}
