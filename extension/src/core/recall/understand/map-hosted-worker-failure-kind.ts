/**
 * Worker AiProviderErrorKind → 扩展 ClueLlmFailureKind（单一映射表）。
 * 上游鉴权/限流等一律 provider_error；auth 只留给 Worker 自身 401 / missing_auth。
 */

import type { ClueLlmFailureKind } from '@/core/recall/understand/clue-llm-failure-kind'

/** 与 Worker `AiProviderErrorKind` 字面量对齐的闭集。 */
export const HOSTED_WORKER_FAILURE_KINDS = [
  'rate_limit_minute',
  'quota_exhausted_daily',
  'payment_required',
  'auth_failed',
  'http_4xx',
  'upstream_5xx',
  'timeout',
  'network',
  'invalid_response',
  'empty_response',
  'misconfigured',
  'unknown'
] as const

export type HostedWorkerFailureKind = (typeof HOSTED_WORKER_FAILURE_KINDS)[number]

/**
 * 12 kind → ClueLlmFailureKind。
 * 未知字面量 → provider_error（旧 Worker 缺字段时由调用方另处理）。
 */
export function mapHostedWorkerFailureKind(kind: string | undefined): ClueLlmFailureKind | null {
  if (kind === undefined || kind === '') return null
  switch (kind) {
    case 'timeout':
      return 'timeout'
    case 'network':
      return 'network'
    case 'misconfigured':
      return 'not_configured'
    case 'empty_response':
      return 'empty_response'
    case 'unknown':
      return 'unknown'
    case 'rate_limit_minute':
    case 'quota_exhausted_daily':
    case 'payment_required':
    case 'auth_failed':
    case 'http_4xx':
    case 'upstream_5xx':
    case 'invalid_response':
      return 'provider_error'
    default:
      return 'provider_error'
  }
}
