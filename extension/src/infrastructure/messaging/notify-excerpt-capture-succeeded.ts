import type { ExcerptCaptureSucceededMessage } from '@/core/messaging/ui-messages'
import { UI_MESSAGE_SCOPE } from '@/core/messaging/ui-messages'
import { logger } from '@/infrastructure/logging/logger'

/**
 * 向已打开的扩展页广播「摘录非 duplicate 入库成功」。
 * Side Panel 用会话角标累加；无接收方时 Chrome reject，属正常，静默忽略。
 */
export function notifyExcerptCaptureSucceeded(): void {
  const message: ExcerptCaptureSucceededMessage = {
    scope: UI_MESSAGE_SCOPE,
    type: 'EXCERPT_CAPTURE_SUCCEEDED'
  }
  try {
    void chrome.runtime.sendMessage(message).catch(() => {
      // 无监听页：忽略
    })
  } catch {
    // 测试环境或 runtime 不可用：忽略
  }
  logger.info('Capture', '已广播摘录入库成功（会话角标）')
}
