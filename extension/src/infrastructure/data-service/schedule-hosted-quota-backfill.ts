/**
 * AI 动作响应后异步校准 ai.hosted_quota 信封（不阻塞主路径）。
 * 字段不全 / epoch 不匹配由服务内处理；调用方 fire-and-forget。
 */

import { getSessionEpoch } from '@/core/identity/session-epoch'
import { applyHostedQuotaActionBackfill } from '@/infrastructure/data-service/hosted-quota-service'
import { logger } from '@/infrastructure/logging/logger'

/** 捕获当前 epoch 后异步回填；换号在途结果不污染新账号。 */
export function scheduleHostedQuotaActionBackfill(
  body: unknown,
  epochAtStart: number = getSessionEpoch()
): void {
  void applyHostedQuotaActionBackfill(body, epochAtStart).catch(error => {
    logger.warn('DataService', '动作配额回填失败（不影响主路径）', {
      error: error instanceof Error ? error.message : String(error)
    })
  })
}
