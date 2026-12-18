/**
 * 预期失败族映射：只用现有 cause 枚举 / HTTP 状态码 / 前置状态，禁止 message 字符串嗅探。
 */

import type { LinkExpectedFailureFamily } from '@/dev/link-failure-rate/types'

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
  httpStatus?: number
  /** navigator.onLine；缺省当在线 */
  online?: boolean
  /** hostname；localhost_down 前置 */
  host?: string
}

/**
 * 若属预期族返回族名，否则 null（计入失败率）。
 * HTTP 状态码保留在 cause 槽由调用方上报，本函数不剥状态。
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
