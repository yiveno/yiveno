/**
 * Worker `POST /api/auth/promote` 客户端（仅 Background）。
 * device Bearer + email + claimToken → 绑邮箱转正；不重发 token。
 */

import { classifyFetchFailure, type FetchFailureKind } from '@/infrastructure/logging/fetch-failure'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'

function getApiBaseUrl(): string {
  const fromEnv = import.meta.env.VITE_API_BASE_URL?.trim()
  return fromEnv ? fromEnv.replace(/\/$/, '') : 'http://localhost:8787'
}

/** 日志掩码邮箱（不进正文明文）。 */
export function maskEmailForLog(email: string): string {
  const trimmed = email.trim()
  const at = trimmed.indexOf('@')
  if (at <= 0) return '***'
  return `${trimmed.slice(0, 1)}***@${trimmed.slice(at + 1) || '***'}`
}

export type PromoteAnonymousApiResult =
  | {
      ok: true
      data: { userId: string; email: string; isAnonymous: false }
    }
  | {
      ok: false
      status: number
      error: string
      failureKind?: FetchFailureKind
      url?: string
    }

/**
 * POST /api/auth/promote（必填 claimToken；缺则 Worker 401）。
 * 绝不 log claimToken。
 */
export async function promoteAnonymousViaApi(
  deviceToken: string,
  email: string,
  claimToken: string
): Promise<PromoteAnonymousApiResult> {
  const startedAt = flowStart('Auth', 'promote anonymous')
  const url = `${getApiBaseUrl()}/api/auth/promote`
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${deviceToken}`
      },
      body: JSON.stringify({ email, claimToken })
    })
    const body: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      const error =
        typeof body === 'object' &&
        body !== null &&
        'error' in body &&
        typeof (body as { error: unknown }).error === 'string'
          ? (body as { error: string }).error
          : `http_${response.status}`
      flowFail('Auth', 'promote anonymous', startedAt, new Error(error), {
        status: response.status,
        url,
        failureKind: 'http',
        emailMasked: maskEmailForLog(email)
      })
      return { ok: false, status: response.status, error, failureKind: 'http', url }
    }
    if (
      typeof body !== 'object' ||
      body === null ||
      (body as { success?: unknown }).success !== true ||
      typeof (body as { data?: unknown }).data !== 'object' ||
      (body as { data?: unknown }).data === null
    ) {
      flowFail('Auth', 'promote anonymous', startedAt, new Error('invalid_promote_response'), {
        status: response.status,
        url,
        failureKind: 'invalid_response'
      })
      return {
        ok: false,
        status: 500,
        error: 'invalid_promote_response',
        failureKind: 'invalid_response',
        url
      }
    }
    const data = (body as { data: { userId: string; email: string; isAnonymous: boolean } }).data
    if (
      typeof data.userId !== 'string' ||
      typeof data.email !== 'string' ||
      data.isAnonymous !== false
    ) {
      flowFail('Auth', 'promote anonymous', startedAt, new Error('invalid_promote_data'), {
        status: 500,
        url,
        failureKind: 'invalid_response'
      })
      return {
        ok: false,
        status: 500,
        error: 'invalid_promote_data',
        failureKind: 'invalid_response',
        url
      }
    }
    flowOk('Auth', 'promote anonymous', startedAt, {
      userId: data.userId,
      emailMasked: maskEmailForLog(data.email)
    })
    return {
      ok: true,
      data: { userId: data.userId, email: data.email, isAnonymous: false }
    }
  } catch (error) {
    const classified = classifyFetchFailure(error, url)
    const message = error instanceof Error ? error.message : 'promote_network'
    flowFail('Auth', 'promote anonymous', startedAt, classified, {
      url: classified.url,
      failureKind: classified.failureKind,
      status: 0
    })
    return {
      ok: false,
      status: 0,
      error: message,
      failureKind: classified.failureKind,
      url: classified.url
    }
  }
}
