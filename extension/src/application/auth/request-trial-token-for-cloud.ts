/**
 * 云端需求时确保可用 Bearer（安装级试用令牌）。
 * fire-and-forget：不 await、不向调用方抛错；本次查询继续走规则降级。
 * 建成后补挂线索 LLM completer 与静默 embedding 维护。
 */

import { scheduleSilentMemoryEmbeddingMaintenance } from '@/application/memory/ensure-memory-embedding-maintenance'
import { refreshClueLlmCompleterFromDevConfig } from '@/application/recall/refresh-clue-llm-completer'
import { ensureTrialToken } from '@/infrastructure/auth/ensure-trial-token'
import { getWorkerApiAccessToken } from '@/infrastructure/identity/worker-api-access-token'
import { logger } from '@/infrastructure/logging/logger'
import { getUserSettings } from '@/infrastructure/settings/user-settings-service'

/**
 * 在云端能力入口触发试用令牌准备（如 Recall 线索 LLM）。
 * @param reason 触发原因（日志用），如 `recall_clue_llm`
 */
export function requestTrialTokenForCloudNeed(reason: string): void {
  void runRequestCloudAuthForNeed(reason).catch(error => {
    logger.warn('Auth', '云端需求试用令牌请求失败（静默）', {
      reason,
      error: error instanceof Error ? error.message : String(error)
    })
  })
}

async function runRequestCloudAuthForNeed(reason: string): Promise<void> {
  const settings = await getUserSettings()
  if (!settings.aiFeaturesEnabled) {
    logger.info('Auth', '云端需求试用令牌跳过：aiFeaturesEnabled=false', { reason })
    return
  }

  const bearer = await getWorkerApiAccessToken()
  if (bearer) {
    logger.info('Auth', '云端需求试用令牌跳过：已有 bearer', { reason })
    return
  }

  logger.info('Auth', '云端需求：ensure 试用令牌', { reason })
  const result = await ensureTrialToken()
  if (result.status !== 'ready') {
    logger.info('Auth', '云端需求试用令牌未建成', { reason, error: result.error })
    return
  }

  // 建成（含 already/reused）：补挂 hosted completer + 静默 embedding
  await refreshClueLlmCompleterFromDevConfig()
  scheduleSilentMemoryEmbeddingMaintenance('trial_token_ready')
  logger.info('Auth', '云端需求试用令牌已就绪并补挂 AI', {
    reason,
    note: result.note,
    installId: result.session.installId
  })
}
