/**
 * 线索 LLM 理解失败原因（闭集；UI 文案按 kind 分流）。
 * 分类只看结构化信息（HTTP 状态、Worker `error` 字段、异常 `name`），禁止字符串嗅探。
 */

import { mapHostedWorkerFailureKind } from '@/core/recall/understand/map-hosted-worker-failure-kind'

/** 线索 LLM 理解失败原因闭集。 */
export type ClueLlmFailureKind =
  | 'quota_monthly' // 本月配额用完（429 + quota_exceeded；非匿名）
  | 'quota_daily' // 当日软盖用完（429 + daily_cap_exceeded）
  | 'trial_quota_exhausted' // 安装级试用 LLM 终身用尽（429 + quota_exceeded + tier=trial）
  | 'anonymous_quota_exhausted' // 存量兼容：旧 tier=anonymous（C2 后不应再签发）
  | 'timeout' // 客户端 Abort 或 Worker failureKind=timeout（上游超时）
  | 'network' // fetch 抛错或 Worker failureKind=network
  | 'auth' // 无 token 或 401（登录过期/缺失）
  | 'provider_error' // 上游 provider 返回的错误（5xx/限流/校验等；不含超时/网络/配额）
  | 'not_configured' // Worker 503 ai_provider_not_configured / kv_not_configured
  | 'empty_response' // 200 但无 text
  | 'unknown' // 以上都不是（最后手段；必须记日志）

/** 配额快照（仅 quota_* kind 有值；数字来自 Worker 响应）。 */
export type ClueLlmFailureQuotaSnapshot = {
  used: number
  limit: number
  dailyUsed: number
  dailyLimit: number
}

/** 分类函数的结构化输入（不许用 message 文案嗅探）。 */
export type ClassifyClueLlmFailureInput = {
  /** HTTP 状态码；fetch 抛错时可为 undefined。 */
  status?: number
  /** Worker JSON 的 `error` 字段（精确相等比较）。 */
  workerError?: string
  /** Worker 429 JSON 的 `tier`（精确相等；匿名试用分流）。 */
  tier?: string
  /** Worker 500 JSON 的 `failureKind`（精确相等）。 */
  workerFailureKind?: string
  /** 异常 `name`（TimeoutError / AbortError 等）。 */
  errorName?: string
  /** 已知语义捷径：无 token / 空 text。 */
  known?: 'missing_auth' | 'empty_response'
}

/** Worker 未配置类 error 字段。 */
const NOT_CONFIGURED_ERRORS = new Set(['ai_provider_not_configured', 'kv_not_configured'])

/**
 * 将结构化失败信息分类为 ClueLlmFailureKind。
 * 仅做 status / workerError / errorName / known 的精确分支，禁止 message.includes。
 */
export function classifyClueLlmFailure(input: ClassifyClueLlmFailureInput): ClueLlmFailureKind {
  if (input.known === 'missing_auth') {
    return 'auth'
  }
  if (input.known === 'empty_response') {
    return 'empty_response'
  }

  const errorName = input.errorName
  if (errorName === 'TimeoutError' || errorName === 'AbortError') {
    return 'timeout'
  }

  const status = input.status
  if (status === undefined) {
    // 无 HTTP 状态：非超时已在上方返回；其余 unknown。
    // fetch 网络失败由 hosted client 显式抛 HostedCompleteError('network')，不经本分支猜。
    return 'unknown'
  }

  const workerError = input.workerError
  if (status === 429) {
    if (workerError === 'quota_exceeded') {
      // 匿名终身档与 Free/Pro 月配额共用 error 码；靠 tier 分流
      if (input.tier === 'trial') {
        return 'trial_quota_exhausted'
      }
      if (input.tier === 'anonymous') {
        return 'anonymous_quota_exhausted'
      }
      return 'quota_monthly'
    }
    if (workerError === 'daily_cap_exceeded') {
      return 'quota_daily'
    }
    return 'unknown'
  }
  if (status === 401) {
    return 'auth'
  }
  if (status === 503 && workerError && NOT_CONFIGURED_ERRORS.has(workerError)) {
    return 'not_configured'
  }
  // 订阅投影查询基础设施失败：503 可归因（reasonCode 另见日志）；UI 走 provider_error 稍后再试
  if (status === 503 && workerError === 'subscription_status_failed') {
    return 'provider_error'
  }
  // 500/502/504：按 Worker failureKind 归因；JSON/Zod/commit 失败走 provider_error，禁止折 unknown / 配额类
  if (status === 500 || status === 502 || status === 504) {
    const mapped = mapHostedWorkerFailureKind(input.workerFailureKind)
    if (mapped !== null) {
      return mapped
    }
    if (
      workerError === 'json_failed' ||
      workerError === 'schema_failed' ||
      workerError === 'quota_commit_failed' ||
      workerError === 'provider_failed'
    ) {
      return 'provider_error'
    }
    // 旧 Worker 缺 failureKind → provider_error（不得 unknown）
    return 'provider_error'
  }
  return 'unknown'
}

/**
 * 托管补全失败（带 kind；供 understand 层透传到 UI）。
 * message 仅供日志；UI 只读 kind / quota。
 */
/** 上游归因字段（无用户内容；供日志 / 探针聚合）。 */
export type HostedCompleteErrorAttribution = {
  /** 上游 HTTP status（Worker providerStatus）。 */
  providerStatus?: number
  /** 厂商错误码。 */
  vendorCode?: string
  /** Worker 判定是否可重试（扩展侧不感知重试，仅观测）。 */
  retryable?: boolean
  /** Worker 原始 failureKind。 */
  workerFailureKind?: string
  /** Worker 报告的逻辑请求耗时。 */
  latencyMs?: number
  /** 503 等：Worker reasonCode（如 subscription_status_failed 子码）。 */
  reasonCode?: string
  /**
   * 探针 cause 覆盖：调用方主动截断（SANE / adjudicate）记 `aborted` 预期族，不进失败率。
   * 业务 kind 仍可为 timeout（UI 降级口径）；探针只读本字段。
   */
  probeCause?: 'aborted'
  /**
   * 鉴权面：试用令牌 401 时 UI 勿提示「重新登录」（仍 kind=auth，探针仍剔 auth）。
   */
  authSurface?: 'trial'
}

export class HostedCompleteError extends Error {
  readonly kind: ClueLlmFailureKind
  readonly status?: number
  readonly quota?: ClueLlmFailureQuotaSnapshot
  readonly providerStatus?: number
  readonly vendorCode?: string
  readonly retryable?: boolean
  readonly workerFailureKind?: string
  readonly latencyMs?: number
  readonly reasonCode?: string
  readonly probeCause?: 'aborted'
  readonly authSurface?: 'trial'

  constructor(
    kind: ClueLlmFailureKind,
    message: string,
    options?: {
      status?: number
      quota?: ClueLlmFailureQuotaSnapshot
    } & HostedCompleteErrorAttribution
  ) {
    super(message)
    this.name = 'HostedCompleteError'
    this.kind = kind
    if (options?.status !== undefined) {
      this.status = options.status
    }
    if (options?.quota !== undefined) {
      this.quota = options.quota
    }
    if (options?.providerStatus !== undefined) {
      this.providerStatus = options.providerStatus
    }
    if (options?.vendorCode !== undefined) {
      this.vendorCode = options.vendorCode
    }
    if (options?.retryable !== undefined) {
      this.retryable = options.retryable
    }
    if (options?.workerFailureKind !== undefined) {
      this.workerFailureKind = options.workerFailureKind
    }
    if (options?.latencyMs !== undefined) {
      this.latencyMs = options.latencyMs
    }
    if (options?.reasonCode !== undefined) {
      this.reasonCode = options.reasonCode
    }
    if (options?.probeCause !== undefined) {
      this.probeCause = options.probeCause
    }
    if (options?.authSurface !== undefined) {
      this.authSurface = options.authSurface
    }
  }
}

/**
 * 从任意抛错取出失败 kind（hosted typed → 其 kind；超时名 → timeout；其余 unknown）。
 */
export function resolveClueLlmFailureKindFromError(error: unknown): ClueLlmFailureKind {
  if (error instanceof HostedCompleteError) {
    return error.kind
  }
  if (error instanceof Error) {
    return classifyClueLlmFailure({ errorName: error.name })
  }
  return 'unknown'
}

/** 仅 HostedCompleteError 且为配额类时返回快照。 */
export function resolveClueLlmFailureQuotaFromError(
  error: unknown
): ClueLlmFailureQuotaSnapshot | undefined {
  if (!(error instanceof HostedCompleteError)) {
    return undefined
  }
  if (
    error.kind !== 'quota_monthly' &&
    error.kind !== 'quota_daily' &&
    error.kind !== 'anonymous_quota_exhausted'
  ) {
    return undefined
  }
  return error.quota
}
