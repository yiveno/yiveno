/**
 * 媒体字节上传队列闹钟（独立于摘录 memorySyncLifecycle）。
 */

import { ensureBackgroundBootstrapped } from '@/background/bootstrap-ready'
import {
  kickMediaUploadQueue,
  MEDIA_UPLOAD_ALARM_NAME
} from '@/application/sync/media-upload-queue'
import { logger } from '@/infrastructure/logging/logger'

let registered = false

export function registerMediaUploadAlarmListener(): void {
  if (registered) {
    return
  }
  chrome.alarms.onAlarm.addListener(alarm => {
    if (alarm.name !== MEDIA_UPLOAD_ALARM_NAME) {
      return
    }
    void ensureBackgroundBootstrapped()
      .then(() => {
        kickMediaUploadQueue()
      })
      .catch(error => {
        logger.error('MemorySync', '媒体上传闹钟 tick 异常', error)
      })
  })
  registered = true
  logger.info('MemorySync', '媒体上传闹钟监听已注册')
}

export function resetMediaUploadAlarmListenerForTests(): void {
  registered = false
}
