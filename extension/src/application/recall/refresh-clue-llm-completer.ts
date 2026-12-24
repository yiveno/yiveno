/**
 * 注册线索理解 LLM completer。
 * 优先级：关 AI → 空；已登录 → hosted（Free/Pro 配额分档）；
 * 开发构建未登录 → clue IP 配额代理；正式未登录 → 规则。
 */

import {
  getClueLlmCompleter,
  setClueLlmCompleter,
  setClueLlmCompleterDetailed
} from '@/application/recall/clue-llm-completer-registry'
import {
  createClueUnderstandApiCompleter,
  createClueUnderstandApiCompleterDetailed
} from '@/infrastructure/ai/clue-understand-api-client'
import {
  createHostedClueUnderstandApiCompleter,
  createHostedClueUnderstandApiCompleterDetailed
} from '@/infrastructure/ai/hosted-clue-understand-api-client'
import { getWorkerApiAccessToken } from '@/infrastructure/identity/worker-api-access-token'
import { getUserSettings } from '@/infrastructure/settings/user-settings-service'
import type { UserSettings } from '@/core/settings/user-settings'
import { logger } from '@/infrastructure/logging/logger'
import { WORKER_ROUTES } from '@yiveno/types'

/** 按需懒初始化 single-flight（冷启动首条 Recall 不等 bootstrap 延后步）。 */
let ensureInFlight: Promise<void> | null = null

/** 本 SW 会话是否已成功跑过至少一次 refresh（含 settings 透传）。 */
let completerReadyThisSwSession = false

export type RefreshClueLlmCompleterOptions = {
  /** 已读好的设置；传入则不再 getUserSettings */
  settings?: UserSettings
}

/** 启动时 / AI 开关 / 订阅刷新后挂载线索 LLM。 */
export async function refreshClueLlmCompleterFromDevConfig(
  options: RefreshClueLlmCompleterOptions = {}
): Promise<void> {
  const settings = options.settings ?? (await getUserSettings())
  if (!settings.aiFeaturesEnabled) {
    setClueLlmCompleter(null)
    setClueLlmCompleterDetailed(null)
    completerReadyThisSwSession = true
    logger.info('ClueLlm', '用户已关闭 AI 功能，线索理解降级为规则')
    return
  }

  // 有 device token（或迁移窗口旧 access）→ hosted；无则匿名 rules / DEV IP
  const bearer = await getWorkerApiAccessToken()
  if (bearer) {
    const accessTokenProvider = async () => getWorkerApiAccessToken()
    setClueLlmCompleter(createHostedClueUnderstandApiCompleter(accessTokenProvider))
    setClueLlmCompleterDetailed(createHostedClueUnderstandApiCompleterDetailed(accessTokenProvider))
    completerReadyThisSwSession = true
    const apiBase = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8787'
    logger.info('ClueLlm', '已启用托管线索理解（/api/ai/hosted/complete，登录 Free/Pro 配额）', {
      apiBase,
      endpoint: `${String(apiBase).replace(/\/$/, '')}${WORKER_ROUTES.AI_HOSTED_COMPLETE}`
    })
    return
  }

  // 开发构建：未登录仍可用 IP 配额 clue 代理
  if (import.meta.env.DEV) {
    setClueLlmCompleter(createClueUnderstandApiCompleter())
    setClueLlmCompleterDetailed(createClueUnderstandApiCompleterDetailed())
    completerReadyThisSwSession = true
    const apiBase = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8787'
    logger.info('ClueLlm', '开发模式：未登录走 /api/ai/clue/complete（IP 日配额）', {
      apiBase
    })
    return
  }

  setClueLlmCompleter(null)
  setClueLlmCompleterDetailed(null)
  completerReadyThisSwSession = true
  logger.info('ClueLlm', '未登录，线索理解降级为规则（正式托管须登录）')
}

/**
 * Recall 首次消费前：若本会话尚未挂载 completer，则 single-flight 懒初始化。
 * 有本地 token 时不等 uninstall/locale 网络步；可复用调用方已读 settings。
 */
export async function ensureClueLlmCompleterReady(
  options: RefreshClueLlmCompleterOptions = {}
): Promise<void> {
  if (completerReadyThisSwSession || getClueLlmCompleter() != null) {
    completerReadyThisSwSession = true
    return
  }
  if (ensureInFlight) {
    return ensureInFlight
  }
  ensureInFlight = refreshClueLlmCompleterFromDevConfig(options)
    .catch(error => {
      // fail-open：挂载失败则沿用规则理解，避免冷启动 / 单测无 chrome 时整条 Recall 抛错
      completerReadyThisSwSession = true
      logger.warn('ClueLlm', '按需挂载 completer 失败，沿用规则理解', {
        error: error instanceof Error ? error.message : String(error)
      })
    })
    .finally(() => {
      ensureInFlight = null
    })
  return ensureInFlight
}

/** 测试用：重置懒初始化闸门。 */
export function resetClueLlmCompleterEnsureForTests(): void {
  ensureInFlight = null
  completerReadyThisSwSession = false
}
