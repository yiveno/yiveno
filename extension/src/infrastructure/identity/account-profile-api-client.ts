/**
 * Worker 账号资料 HTTP 客户端（仅 Background）。
 * 当前仅称呼 preferredName；Bearer 走 device / 正式 token。
 */

import {
  classifyFetchFailure,
  FetchFailureError,
  httpFetchFailure,
  invalidResponseFetchFailure
} from '@/infrastructure/logging/fetch-failure'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { normalizePreferredName } from '@/core/identity/preferred-name'
import { WORKER_ROUTES } from '@yiveno/types'

function getApiBaseUrl(): string {
  const fromEnv = import.meta.env.VITE_API_BASE_URL?.trim()
  return fromEnv ? fromEnv.replace(/\/$/, '') : 'http://localhost:8787'
}

function authHeaders(accessToken: string): HeadersInit {
  return {
    authorization: `Bearer ${accessToken.trim()}`,
    'content-type': 'application/json'
  }
}

function readErrorCode(body: unknown, status: number): string {
  if (
    typeof body === 'object' &&
    body !== null &&
    'error' in body &&
    typeof (body as { error: unknown }).error === 'string'
  ) {
    const code = (body as { error: string }).error.trim()
    if (code) return code
  }
  return `http_${status}`
}

function parsePreferredNamePayload(body: unknown, url: string, status: number): string {
  if (
    typeof body !== 'object' ||
    body === null ||
    (body as { success?: unknown }).success !== true ||
    typeof (body as { data?: unknown }).data !== 'object' ||
    (body as { data: unknown }).data === null
  ) {
    throw invalidResponseFetchFailure(url, status, 'invalid_profile_response')
  }
  const raw = (body as { data: { preferredName?: unknown } }).data.preferredName
  return normalizePreferredName(raw ?? '')
}

/** GET /api/auth/profile */
export async function fetchAccountPreferredName(accessToken: string): Promise<string> {
  const startedAt = flowStart('Account', '拉取账号称呼')
  const url = `${getApiBaseUrl()}${WORKER_ROUTES.AUTH_PROFILE}`
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: authHeaders(accessToken)
    })
    const body: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      throw httpFetchFailure(url, response.status, readErrorCode(body, response.status))
    }
    const preferredName = parsePreferredNamePayload(body, url, response.status)
    flowOk('Account', '拉取账号称呼', startedAt, {
      empty: preferredName.length === 0,
      length: preferredName.length
    })
    return preferredName
  } catch (error) {
    const classified = error instanceof FetchFailureError ? error : classifyFetchFailure(error, url)
    flowFail('Account', '拉取账号称呼', startedAt, classified)
    throw classified
  }
}

/** PATCH /api/auth/profile */
export async function updateAccountPreferredName(
  accessToken: string,
  preferredName: string
): Promise<string> {
  const startedAt = flowStart('Account', '更新账号称呼')
  const url = `${getApiBaseUrl()}${WORKER_ROUTES.AUTH_PROFILE}`
  const normalized = normalizePreferredName(preferredName)
  try {
    const response = await fetch(url, {
      method: 'PATCH',
      headers: authHeaders(accessToken),
      body: JSON.stringify({ preferredName: normalized })
    })
    const body: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      throw httpFetchFailure(url, response.status, readErrorCode(body, response.status))
    }
    const saved = parsePreferredNamePayload(body, url, response.status)
    flowOk('Account', '更新账号称呼', startedAt, {
      empty: saved.length === 0,
      length: saved.length
    })
    return saved
  } catch (error) {
    const classified = error instanceof FetchFailureError ? error : classifyFetchFailure(error, url)
    flowFail('Account', '更新账号称呼', startedAt, classified)
    throw classified
  }
}
