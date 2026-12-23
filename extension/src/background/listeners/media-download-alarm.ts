/**
 * 媒体云字节下拉闹钟（独立于上传与摘录 sync）。
 */

import { ensureBackgroundBootstrapped } from '@/background/bootstrap-ready'
import {
  kickMediaDownloadQueue,
  MEDIA_DOWNLOAD_ALARM_NAME
} from '@/application/sync/media-download-queue'
import { logger } from '@/infrastructure/logging/logger'

let registered = false

export function registerMediaDownloadAlarmListener(): void {
  if (registered) {
    return
  }
  chrome.alarms.onAlarm.addListener(alarm => {
    if (alarm.name !== MEDIA_DOWNLOAD_ALARM_NAME) {
      return
    }
    void ensureBackgroundBootstrapped()
      .then(() => {
        kickMediaDownloadQueue()
      })
      .catch(error => {
        logger.error('MemorySync', '媒体下拉闹钟 tick 异常', error)
      })
  })
  registered = true
  logger.info('MemorySync', '媒体下拉闹钟监听已注册')
}

export function resetMediaDownloadAlarmListenerForTests(): void {
  registered = false
}
