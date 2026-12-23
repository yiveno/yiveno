/**
 * 图片隐私 ack 成功后的媒体队列踢脚（与 ack 持久化解耦；失败不回滚 ack）。
 */

import { kickMediaDownloadQueue } from '@/application/sync/media-download-queue'
import { kickMediaUploadQueue } from '@/application/sync/media-upload-queue'
import { logger } from '@/infrastructure/logging/logger'

/** 尽力踢上传/下拉队列；同步抛错或 fire-and-forget 内异常仅记日志。 */
export function kickMediaByteQueuesAfterImagePrivacyAck(): void {
  try {
    kickMediaUploadQueue()
    kickMediaDownloadQueue()
  } catch (error) {
    logger.warn('Privacy', '图片隐私确认后踢媒体队列失败（ack 已保存）', {
      failurePhase: 'media_kick',
      error: error instanceof Error ? error.message : String(error)
    })
  }
}
