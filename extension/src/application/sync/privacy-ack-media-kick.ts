/**
 * 图片隐私 ack 成功后：先拉云端 media refs，再踢上下行队列。
 * 与 ack 持久化解耦；失败不回滚 ack。
 *
 * 根因：ack 前 runMediaRefPullRound 因未 ack 直接 return → 本机无 cloud_pending；
 * 若 ack 后只 kick 队列不 pull refs，金库会一直「未存本机 / 逐张保存」。
 */

import { runMediaRefPullRound } from '@/application/sync/media-byte-sync-pull'
import { kickMediaDownloadQueue } from '@/application/sync/media-download-queue'
import { kickMediaUploadQueue } from '@/application/sync/media-upload-queue'
import { getAccountBinding } from '@/infrastructure/identity/local-profile-service'
import { logger } from '@/infrastructure/logging/logger'

/** 尽力拉 refs + 踢上传/下拉；同步抛错或异步异常仅记日志。 */
export function kickMediaByteQueuesAfterImagePrivacyAck(): void {
  void (async () => {
    try {
      const binding = await getAccountBinding()
      if (binding?.accountId) {
        await runMediaRefPullRound(binding.accountId)
      } else {
        logger.info('Privacy', '图片隐私确认后无绑定，跳过 media refs 下拉')
      }
      kickMediaUploadQueue()
      kickMediaDownloadQueue()
    } catch (error) {
      logger.warn('Privacy', '图片隐私确认后媒体 refs/队列踢脚失败（ack 已保存）', {
        failurePhase: 'media_kick',
        error: error instanceof Error ? error.message : String(error)
      })
      // 仍尝试踢队列，避免 pull 失败时上传/残留 pending 永不跑
      try {
        kickMediaUploadQueue()
        kickMediaDownloadQueue()
      } catch (kickError) {
        logger.warn('Privacy', '图片隐私确认后兜底踢队列仍失败', {
          failurePhase: 'media_kick_fallback',
          error: kickError instanceof Error ? kickError.message : String(kickError)
        })
      }
    }
  })()
}
