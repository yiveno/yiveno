/**
 * 云端需求时请求匿名会话（懒创建）。
 * fire-and-forget：不 await、不向调用方抛错；本次查询继续走规则降级。
 * 建成后补挂线索 LLM completer 与静默 embedding 维护。
 */

import { scheduleSilentMemoryEmbeddingMaintenance } from '@/application/memory/ensure-memory-embedding-maintenance'
import { refreshClueLlmCompleterFromDevConfig } from '@/application/recall/refresh-clue-llm-completer'
import { ensureDeviceSessionReady } from '@/infrastructure/auth/ensure-device-session-ready'
import { getAuthSession } from '@/infrastructure/identity/auth-session-service'
import { getWorkerApiAccessToken } from '@/infrastructure/identity/worker-api-access-token'
import { logger } from '@/infrastructure/logging/logger'
import { getUserSettings } from '@/infrastructure/settings/user-settings-service'

/**
 * 在云端能力入口触发匿名会话创建（如 Recall 线索 LLM）。
 * @param reason 触发原因（日志用），如 `recall_clue_llm`
 */
export function requestAnonymousSessionForCloudNeed(reason: string): void {
  void runRequestAnonymousSessionForCloudNeed(reason).catch(error => {
    logger.warn('Auth', '云端需求匿名会话请求失败（静默）', {
      reason,
      error: error instanceof Error ? error.message : String(error)
    })
  })
}

async function runRequestAnonymousSessionForCloudNeed(reason: string): Promise<void> {
  const settings = await getUserSettings()
  if (!settings.aiFeaturesEnabled) {
    logger.info('Auth', '云端需求匿名会话跳过：aiFeaturesEnabled=false', { reason })
    return
  }

  const bearer = await getWorkerApiAccessToken()
  if (bearer) {
    logger.info('Auth', '云端需求匿名会话跳过：已有 bearer', { reason })
    return
  }

  const legacy = await getAuthSession()
  if (legacy) {
    logger.info('Auth', '云端需求匿名会话跳过：有 legacy 会话', { reason })
    return
  }

  logger.info('Auth', '云端需求：active ensure 匿名会话', { reason })
  const result = await ensureDeviceSessionReady({ createAnonymous: true })
  const newlyCreated = result.note === 'created' || result.note === 'already'
  if (!newlyCreated || !result.device) {
    logger.info('Auth', '云端需求匿名会话未建成', { reason, note: result.note })
    return
  }

  // 本次新建成（含竞态 already）：补挂 hosted completer + 静默 embedding
  await refreshClueLlmCompleterFromDevConfig()
  scheduleSilentMemoryEmbeddingMaintenance('anonymous_session_created')
  logger.info('Auth', '云端需求匿名会话已建成并补挂 AI', {
    reason,
    note: result.note,
    userId: result.device.userId
  })
}
