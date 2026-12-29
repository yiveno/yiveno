/**
 * 托管 LLM 服务端配置
 *
 * 配额与模型由服务端控制，前端仅展示。
 * 默认 hosted chat 走 DeepInfra OpenAI 兼容 API（`AI_PROVIDER=deepinfra`）。
 * 回滚：`AI_PROVIDER=deepseek` + DeepSeek 经 Cloudflare AI Gateway BYOK（Worker 不持 DeepSeek 钥匙）。
 */

/** 默认托管模型（与 wrangler `AI_HOSTED_MODEL`、DeepInfra 目录名对齐） */
export const AI_HOSTED_DEFAULT_MODEL = 'deepseek-ai/DeepSeek-V4.1-Flash-1214'

/** DeepInfra OpenAI 兼容 Chat Completions 端点 */
export const DEEPINFRA_OPENAI_CHAT_COMPLETIONS_URL =
  'https://api.deepinfra.com/v1/openai/chat/completions'

/** 登录 Free：每月 Clue LLM 次数（Normative 起步值） */
// 开发期临时放大（2026-12-19）；上线前恢复 60
export const AI_HOSTED_FREE_MONTHLY_QUOTA = 2000

/** Pro：每月 Clue LLM 次数（Normative 起步值） */
// 开发期临时放大（2026-12-19）；上线前恢复 1000
export const AI_HOSTED_PRO_MONTHLY_QUOTA = 20000

/** 登录 Free：日软盖 */
// 开发期临时放大（2026-12-19）；上线前恢复 10
export const AI_HOSTED_FREE_DAILY_CAP = 200

/** Pro：日软盖 */
// 开发期临时放大（2026-12-19）；上线前恢复 120
export const AI_HOSTED_PRO_DAILY_CAP = 2000

/** 匿名试用：LLM 终身次数（不按月重置） */
// 开发期临时放大（2026-12-19）；上线前恢复 15
export const AI_HOSTED_ANONYMOUS_LIFETIME_QUOTA = 500

/** DeepSeek API 默认 Base URL（未配 Gateway 时的 URL 解析回落；原生 adapter 仍要求 Gateway） */
export const DEEPSEEK_DEFAULT_BASE_URL = 'https://api.deepseek.com'

/** Cloudflare AI Gateway 根域名 */
export const AI_GATEWAY_DEFAULT_HOST = 'https://gateway.ai.cloudflare.com'

/** 客户端可请求的 completion max_tokens 硬上限（防刷费用） */
export const AI_MAX_COMPLETION_TOKENS = 1024

export type DeepSeekEndpointEnv = {
  DEEPSEEK_API_BASE?: string
  /** Cloudflare 账户 ID（AI Gateway URL 段） */
  AI_GATEWAY_ACCOUNT_ID?: string
  /** AI Gateway 名称 / id（Dashboard 创建后填入） */
  AI_GATEWAY_ID?: string
}

export type HostedQuotaEnv = {
  AI_HOSTED_MONTHLY_QUOTA?: string // Pro 月配额覆盖
  AI_HOSTED_FREE_MONTHLY_QUOTA?: string // Free 月配额覆盖
  AI_HOSTED_DAILY_CAP?: string // Pro 日盖覆盖
  AI_HOSTED_FREE_DAILY_CAP?: string // Free 日盖覆盖
  AI_HOSTED_ANONYMOUS_LIFETIME_QUOTA?: string // 匿名终身配额覆盖
  /**
   * 逗号分隔的测试账号 userId 白名单；服务端已验身份、客户端不可伪造。
   * 名单内照常计数，但永不因配额被拒；空 = 无豁免。
   */
  AI_HOSTED_QUOTA_EXEMPT_USER_IDS?: string
}

/**
 * 是否已配置 AI Gateway（account + gateway id 均非空）。
 */
export function isDeepSeekAiGatewayEnabled(env: DeepSeekEndpointEnv): boolean {
  return Boolean(env.AI_GATEWAY_ACCOUNT_ID?.trim() && env.AI_GATEWAY_ID?.trim())
}

export type HostedLlmProviderLogEnv = DeepSeekEndpointEnv & {
  AI_PROVIDER?: string
}

/**
 * 结构化日志：仅 deepseek 回滚路径且 Gateway 已配时为 true。
 * DeepInfra 直连不得误报 viaAiGateway。
 */
export function resolveHostedLlmViaAiGatewayForLog(env: HostedLlmProviderLogEnv): boolean {
  const provider = (env.AI_PROVIDER ?? 'deepinfra').trim().toLowerCase()
  if (provider !== 'deepseek') {
    return false
  }
  return isDeepSeekAiGatewayEnabled(env)
}

/**
 * 解析 DeepSeek Chat Completions 完整 URL。
 *
 * - 已配 Gateway：`…/v1/{account}/{gateway}/deepseek/chat/completions`
 * - 否则直连：`{DEEPSEEK_API_BASE}/v1/chat/completions`
 * - 若 `DEEPSEEK_API_BASE` 已是 Gateway provider 根（含 gateway.ai.cloudflare.com），补 `/chat/completions`
 */
export function resolveDeepSeekChatCompletionsUrl(env: DeepSeekEndpointEnv): string {
  const accountId = env.AI_GATEWAY_ACCOUNT_ID?.trim()
  const gatewayId = env.AI_GATEWAY_ID?.trim()
  if (accountId && gatewayId) {
    return `${AI_GATEWAY_DEFAULT_HOST}/v1/${accountId}/${gatewayId}/deepseek/chat/completions`
  }

  const baseUrl = (env.DEEPSEEK_API_BASE?.trim() || DEEPSEEK_DEFAULT_BASE_URL).replace(/\/$/, '')
  if (baseUrl.includes('gateway.ai.cloudflare.com')) {
    if (baseUrl.endsWith('/chat/completions')) return baseUrl
    return `${baseUrl}/chat/completions`
  }
  return `${baseUrl}/v1/chat/completions`
}

/**
 * 将客户端 maxTokens 钳制到合法区间。
 * `hardCap` 默认全局 1024；dreaming 等任务可传入更高任务天花板（见 resolveCompletionTokensHardCap）。
 */
export function clampCompletionMaxTokens(
  requested: number | undefined,
  fallback: number,
  hardCap: number = AI_MAX_COMPLETION_TOKENS
): number {
  const cap =
    Number.isFinite(hardCap) && hardCap > 0 ? Math.floor(hardCap) : AI_MAX_COMPLETION_TOKENS
  const raw = requested ?? fallback
  if (!Number.isFinite(raw)) {
    return Math.min(cap, Math.max(1, Math.floor(fallback)))
  }
  return Math.min(cap, Math.max(1, Math.floor(raw)))
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const parsed = Number.parseInt(raw ?? '', 10)
  if (Number.isFinite(parsed) && parsed > 0) {
    return parsed
  }
  return fallback
}

/**
 * 是否为配额豁免测试账号（env 白名单精确匹配）。
 * env 未设或为空 → false；按逗号/空白切分后 trim、去空项。
 */
export function isQuotaExemptUser(env: HostedQuotaEnv, userId: string): boolean {
  const raw = env.AI_HOSTED_QUOTA_EXEMPT_USER_IDS
  if (!raw || !raw.trim()) return false
  const ids = raw
    .split(/[,\s]+/)
    .map(part => part.trim())
    .filter(Boolean)
  return ids.includes(userId)
}

/**
 * 解析托管 LLM 每月配额上限（按是否 Pro 分档）。
 */
export function resolveHostedMonthlyQuota(env: HostedQuotaEnv, isPro: boolean): number {
  if (isPro) {
    return parsePositiveInt(env.AI_HOSTED_MONTHLY_QUOTA, AI_HOSTED_PRO_MONTHLY_QUOTA)
  }
  return parsePositiveInt(env.AI_HOSTED_FREE_MONTHLY_QUOTA, AI_HOSTED_FREE_MONTHLY_QUOTA)
}

/**
 * 解析匿名档 LLM 终身配额。
 */
export function resolveHostedAnonymousLifetimeQuota(env: HostedQuotaEnv): number {
  return parsePositiveInt(
    env.AI_HOSTED_ANONYMOUS_LIFETIME_QUOTA,
    AI_HOSTED_ANONYMOUS_LIFETIME_QUOTA
  )
}

/**
 * 解析托管 LLM 日软盖。
 */
export function resolveHostedDailyCap(env: HostedQuotaEnv, isPro: boolean): number {
  if (isPro) {
    return parsePositiveInt(env.AI_HOSTED_DAILY_CAP, AI_HOSTED_PRO_DAILY_CAP)
  }
  return parsePositiveInt(env.AI_HOSTED_FREE_DAILY_CAP, AI_HOSTED_FREE_DAILY_CAP)
}

/**
 * 解析托管 LLM 模型名称
 */
export function resolveHostedModel(env: { AI_HOSTED_MODEL?: string }): string {
  const model = env.AI_HOSTED_MODEL?.trim()
  return model || AI_HOSTED_DEFAULT_MODEL
}

/**
 * 生成 Free 档自然月配额 KV Key（UTC 月；Pro 走订阅周期键 `ai_usage:{id}:p:YYYY-MM-DD`）。
 */
export function buildMonthlyUsageKey(userId: string, date = new Date()): string {
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  return `ai_usage:${userId}:${year}-${month}`
}

/**
 * 生成当日软盖 KV Key（UTC 日）
 */
export function buildDailyUsageKey(userId: string, date = new Date()): string {
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `ai_usage_day:${userId}:${year}-${month}-${day}`
}

/**
 * 匿名档终身配额 KV Key（无月份段，不重置）
 */
export function buildLifetimeUsageKey(userId: string): string {
  return `ai_usage_lifetime:${userId}`
}
