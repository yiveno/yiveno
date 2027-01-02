/**
 * 网络 fetch 失败分类与错误类型（开发者日志用）。
 * detail 供 logger 首行展示；message 保留调用方原 code / 原文，避免匹配语义漂移。
 */

/** 网络失败类别。 */
export type FetchFailureKind =
  | 'network' // 网络不可达（TypeError）
  | 'timeout' // 超时（TimeoutError）
  | 'aborted' // 中止（AbortError）
  | 'http' // HTTP 非 2xx
  | 'invalid_response' // 响应体格式异常
  | 'unknown' // 其余

/**
 * 日志用 URL：只留 origin + pathname，剥 query / hash。
 * 解析失败时手动剥 `?` / `#` 之后部分。
 */
export function sanitizeUrlForLog(url: string): string {
  const trimmed = url.trim()
  if (!trimmed) {
    return trimmed
  }
  const parsed = URL.parse(trimmed)
  if (parsed) {
    return `${parsed.origin}${parsed.pathname}`
  }
  const withoutHash = trimmed.split('#')[0] ?? trimmed
  const q = withoutHash.indexOf('?')
  return q >= 0 ? withoutHash.slice(0, q) : withoutHash
}

/**
 * 读 Error / DOMException 的 name（不做 message 嗅探）。
 * `Error.isError` 跨 realm 识别 Error 与 DOMException（Chrome 134+）。
 */
function readFailureName(value: unknown): string | undefined {
  if (Error.isError(value)) {
    return value.name
  }
  return undefined
}

/**
 * 从 AbortError 取嵌套超时源：同时看 cause 与 reason。
 */
function nestedAbortTimeoutSources(error: object): unknown[] {
  const sources: unknown[] = []
  if ('cause' in error) {
    sources.push((error as { cause?: unknown }).cause)
  }
  if ('reason' in error) {
    sources.push((error as { reason?: unknown }).reason)
  }
  return sources
}

/**
 * 按 Error/DOMException.name 分类（不做 message 字符串嗅探）。
 * AbortSignal.timeout：规范为 TimeoutError；部分 runtime 外层 AbortError 且 cause/reason 为 TimeoutError → 仍归 timeout。
 */
export function classifyFetchFailureKind(error: unknown): FetchFailureKind {
  const name = readFailureName(error)
  if (name === 'TimeoutError') {
    return 'timeout'
  }
  if (name === 'AbortError' && error && typeof error === 'object') {
    for (const nested of nestedAbortTimeoutSources(error)) {
      if (readFailureName(nested) === 'TimeoutError') {
        return 'timeout'
      }
    }
    return 'aborted'
  }
  if (error instanceof TypeError) {
    return 'network'
  }
  return 'unknown'
}

/**
 * 中文类别文案 + 地址（开发者日志；不走 i18n）。
 */
export function buildFetchFailureDetail(
  kind: FetchFailureKind,
  url: string,
  status?: number
): string {
  switch (kind) {
    case 'network':
      return `网络不可达：${url}`
    case 'timeout':
      return `请求超时：${url}`
    case 'aborted':
      return `请求中止：${url}`
    case 'http':
      return status !== undefined ? `HTTP ${status}：${url}` : `HTTP：${url}`
    case 'invalid_response':
      return `响应格式异常：${url}`
    case 'unknown':
      return `请求失败：${url}`
  }
}

/** 带 failureKind / url / detail 的网络失败错误。 */
export class FetchFailureError extends Error {
  readonly failureKind: FetchFailureKind
  /** 已 sanitize 的目标地址 */
  readonly url: string
  readonly detail: string
  readonly status?: number
  /** push 部分失败：服务端已确认处理的请求前缀条数（含跳过 stale） */
  readonly confirmedCount?: number
  /** push 部分失败：实际 upsert 写入条数 */
  readonly written?: number
  readonly failedCount?: number
  /** 429 / 503 服务端返回的 Retry-After（毫秒） */
  readonly retryAfterMs?: number

  constructor(input: {
    failureKind: FetchFailureKind
    url: string
    message: string
    detail?: string
    status?: number
    confirmedCount?: number
    written?: number
    failedCount?: number
    retryAfterMs?: number
  }) {
    super(input.message)
    this.name = 'FetchFailureError'
    this.failureKind = input.failureKind
    this.url = input.url
    this.detail =
      input.detail ?? buildFetchFailureDetail(input.failureKind, input.url, input.status)
    if (input.status !== undefined) {
      this.status = input.status
    }
    if (input.confirmedCount !== undefined) {
      this.confirmedCount = input.confirmedCount
    }
    if (input.written !== undefined) {
      this.written = input.written
    }
    if (input.failedCount !== undefined) {
      this.failedCount = input.failedCount
    }
    if (input.retryAfterMs !== undefined) {
      this.retryAfterMs = input.retryAfterMs
    }
  }
}

/**
 * 解析 HTTP Retry-After 头（支持非负整数秒或 HTTP-date）；无法解析返回 undefined。
 */
export function parseRetryAfterMs(
  headerValue: string | null,
  nowMs = Date.now()
): number | undefined {
  if (!headerValue) {
    return undefined
  }
  const trimmed = headerValue.trim()
  if (!trimmed) {
    return undefined
  }
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number.parseInt(trimmed, 10)
    return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : undefined
  }
  const parsedDate = Date.parse(trimmed)
  if (Number.isFinite(parsedDate)) {
    const delta = parsedDate - nowMs
    return delta > 0 ? delta : undefined
  }
  return undefined
}

/**
 * 将未知错误分类为 FetchFailureError；message 保留原 error.message。
 */
export function classifyFetchFailure(error: unknown, url: string): FetchFailureError {
  const sanitized = sanitizeUrlForLog(url)
  const kind = classifyFetchFailureKind(error)
  const message = error instanceof Error && error.message.trim() ? error.message : 'fetch_failed'
  return new FetchFailureError({
    failureKind: kind,
    url: sanitized,
    message,
    detail: buildFetchFailureDetail(kind, sanitized)
  })
}

/** HTTP 非 2xx 工厂；message 通常为 errorCode。 */
export function httpFetchFailure(
  url: string,
  status: number,
  message: string,
  extras?: {
    confirmedCount?: number
    written?: number
    failedCount?: number
    retryAfterMs?: number
  }
): FetchFailureError {
  const sanitized = sanitizeUrlForLog(url)
  return new FetchFailureError({
    failureKind: 'http',
    url: sanitized,
    message,
    status,
    detail: buildFetchFailureDetail('http', sanitized, status),
    ...(extras?.confirmedCount !== undefined ? { confirmedCount: extras.confirmedCount } : {}),
    ...(extras?.written !== undefined ? { written: extras.written } : {}),
    ...(extras?.failedCount !== undefined ? { failedCount: extras.failedCount } : {}),
    ...(extras?.retryAfterMs !== undefined ? { retryAfterMs: extras.retryAfterMs } : {})
  })
}

/** 响应格式异常工厂。 */
export function invalidResponseFetchFailure(
  url: string,
  status: number,
  message: string
): FetchFailureError {
  const sanitized = sanitizeUrlForLog(url)
  return new FetchFailureError({
    failureKind: 'invalid_response',
    url: sanitized,
    message,
    status,
    detail: buildFetchFailureDetail('invalid_response', sanitized, status)
  })
}
