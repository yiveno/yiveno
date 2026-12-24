/**
 * 托管配额响应摘要：与 GET /api/ai/hosted/quota 字段命名对齐。
 * 供 AI 动作成功 / 已扣失败 / 配额耗尽顺路回填；旧客户端可忽略新字段。
 */

import { resolveHostedModel } from '../../config/ai-hosted'
import type { Env } from '../../types/env'
import type { HostedQuotaSnapshot } from './usage-quota'
import type { HostedQuotaTier } from '@yiveno/types'

export type HostedQuotaPublicSummary = {
  model: string
  tier: HostedQuotaTier
  used: number
  limit: number
  remaining: number
  dailyUsed: number
  dailyLimit: number
  dailyRemaining: number
  monthKey: string
  resetsAt: string | null
  embedUsed?: number
  embedLimit?: number
  embedRemaining?: number
}

/** 正式账号：由 HostedQuotaSnapshot + model 拼公开摘要。 */
export function toHostedQuotaPublicSummary(
  snapshot: HostedQuotaSnapshot,
  model: string
): HostedQuotaPublicSummary {
  return {
    model,
    tier: snapshot.tier,
    used: snapshot.used,
    limit: snapshot.limit,
    remaining: snapshot.remaining,
    dailyUsed: snapshot.dailyUsed,
    dailyLimit: snapshot.dailyLimit,
    dailyRemaining: snapshot.dailyRemaining,
    monthKey: snapshot.monthKey,
    resetsAt: snapshot.resetsAt
  }
}

/** 试用：LLM 摘要 + 可选 embed 字段。 */
export function toTrialHostedQuotaPublicSummary(input: {
  model: string
  llm: {
    tier: 'trial' | 'anonymous'
    used: number
    limit: number
    remaining: number
    dailyUsed: number
    dailyLimit: number
    dailyRemaining: number
    resetsAt: string | null
  }
  embed?: { used: number; limit: number; remaining: number }
}): HostedQuotaPublicSummary {
  return {
    model: input.model,
    tier: input.llm.tier,
    used: input.llm.used,
    limit: input.llm.limit,
    remaining: input.llm.remaining,
    dailyUsed: input.llm.dailyUsed,
    dailyLimit: input.llm.dailyLimit,
    dailyRemaining: input.llm.dailyRemaining,
    monthKey: 'lifetime',
    resetsAt: input.llm.resetsAt,
    ...(input.embed
      ? {
          embedUsed: input.embed.used,
          embedLimit: input.embed.limit,
          embedRemaining: input.embed.remaining
        }
      : {})
  }
}

/** 从 env 解析默认 hosted model 名。 */
export function resolveHostedQuotaModelName(env: Env): string {
  return resolveHostedModel(env)
}
