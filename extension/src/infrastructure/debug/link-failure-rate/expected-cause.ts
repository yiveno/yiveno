/**
 * 预期失败族映射：只用现有 cause 枚举 / HTTP 状态码 / 前置状态，禁止 message 字符串嗅探。
 */

import type { LinkExpectedFailureFamily } from '@/infrastructure/debug/link-failure-rate/types'

/** 配额类 cause 闭集（hosted kind + embed/worker code） */
const QUOTA_CAUSES = new Set([
  'quota_monthly',
  'quota_daily',
  'trial_quota_exhausted',
  'anonymous_quota_exhausted',
  'quota_exceeded',
  'daily_cap_exceeded',
  'http_429'
])

/** 鉴权类 cause 闭集 */
const AUTH_CAUSES = new Set([
  'auth',
  'unauthorized',
  'invalid_token',
  'missing_authorization',
  'hosted_missing_auth',
  'no_token'
])

export type ClassifyExpectedInput = {
  cause: string
  /** 仅 Worker/客户端 HTTP 状态；上游 provider 状态不得传入本字段 */
  httpStatus?: number
  /** navigator.onLine；缺省当在线 */
  online?: boolean
  /** hostname；localhost_down 前置 */
  host?: string
}

/**
 * 若属预期族返回族名，否则 null（计入失败率）。
 * 状态码剔除只认 Worker 自身 429/401/403；cause=provider_error 永不因状态剔除。
 */
export function classifyExpectedFailureFamily(
  input: ClassifyExpectedInput
): LinkExpectedFailureFamily | null {
  const cause = input.cause
  const status = input.httpStatus
  const online = input.online !== false
  const host = input.host?.trim().toLowerCase() ?? ''

  if (cause === 'aborted') {
    return 'aborted'
  }

  // 上游 provider 错（含上游 429/401）必须计入失败率，不得误剔成用户配额/鉴权
  if (cause === 'provider_error') {
    return null
  }

  if (QUOTA_CAUSES.has(cause) || status === 429) {
    return 'quota'
  }

  if (AUTH_CAUSES.has(cause) || status === 401 || status === 403) {
    return 'auth'
  }

  // offline：断网 + 网络类 cause
  if (!online && (cause === 'network' || cause === 'offline')) {
    return 'offline'
  }
  if (cause === 'offline') {
    return 'offline'
  }

  // localhost_down：host=localhost 前置 + 网络/超时
  if (
    (host === 'localhost' || host === '127.0.0.1') &&
    (cause === 'network' || cause === 'timeout')
  ) {
    return 'localhost_down'
  }

  return null
}
