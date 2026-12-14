/**
 * 摘录媒体抓取队列闹钟：SW 休眠后唤醒续跑；启动时复位 stale fetching。
 */

import { ensureBackgroundBootstrapped } from '@/background/bootstrap-ready'
import {
  EXCERPT_MEDIA_FETCH_ALARM_NAME,
  kickExcerptMediaQueue,
  recoverExcerptMediaQueueOnStartup
} from '@/application/memory/excerpt-media-queue'
import { logger } from '@/infrastructure/logging/logger'

let registered = false

async function ensureBootstrapReady(): Promise<void> {
  await ensureBackgroundBootstrapped()
}

/** 注册 alarms.onAlarm；启动时复位 stale 并踢队列。 */
export function registerExcerptMediaFetchAlarmListener(): void {
  if (registered) {
    return
  }
  if (typeof chrome === 'undefined' || !chrome.alarms) {
    logger.warn('Memory', '无法注册媒体抓取闹钟：chrome.alarms 不可用')
    return
  }

  chrome.alarms.onAlarm.addListener(alarm => {
    if (alarm.name !== EXCERPT_MEDIA_FETCH_ALARM_NAME) {
      return
    }
    void ensureBootstrapReady()
      .then(() => {
        kickExcerptMediaQueue()
      })
      .catch(error => {
        logger.error('Memory', '媒体抓取闹钟 tick 异常', error)
      })
  })

  registered = true
  logger.info('Memory', '媒体抓取闹钟监听已注册')

  void ensureBootstrapReady()
    .then(() => recoverExcerptMediaQueueOnStartup())
    .catch(error => {
      logger.warn('Memory', '启动时媒体队列恢复失败', error)
    })
}

/** 当前是否已挂上闹钟监听（测试 / 诊断用）。 */
export function isExcerptMediaFetchAlarmListenerRegistered(): boolean {
  return registered
}

/** 测试用：重置监听器注册状态。 */
export function resetExcerptMediaFetchAlarmListenerForTests(): void {
  registered = false
}
