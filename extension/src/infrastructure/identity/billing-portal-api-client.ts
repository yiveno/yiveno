/**
 * Worker Dodo Customer Portal HTTP 客户端（仅 Background）。
 */

import {
  classifyFetchFailure,
  FetchFailureError,
  httpFetchFailure,
  invalidResponseFetchFailure
} from '@/infrastructure/logging/fetch-failure'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { WORKER_ROUTES } from '@yiveno/types'

function getApiBaseUrl(): string {
  const fromEnv = import.meta.env.VITE_API_BASE_URL?.trim()
  return fromEnv ? fromEnv.replace(/\/$/, '') : 'http://localhost:8787'
}

/** POST /api/billing/portal-session → 短时 portalUrl */
export async function createBillingPortalSession(accessToken: string): Promise<string> {
  const startedAt = flowStart('Subscription', '创建 portal-session')
  const url = `${getApiBaseUrl()}${WORKER_ROUTES.BILLING_PORTAL_SESSION}`
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json'
      },
      body: '{}'
    })
    const body: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      const errorCode =
        typeof body === 'object' &&
        body !== null &&
        'error' in body &&
        typeof (body as { error: unknown }).error === 'string'
          ? (body as { error: string }).error
          : `http_${response.status}`
      throw httpFetchFailure(url, response.status, errorCode)
    }
    if (
      typeof body !== 'object' ||
      body === null ||
      (body as { success?: unknown }).success !== true ||
      typeof (body as { data?: unknown }).data !== 'object' ||
      (body as { data: unknown }).data === null
    ) {
      throw invalidResponseFetchFailure(url, response.status, 'invalid_portal_response')
    }
    const portalUrl = (body as { data: { portalUrl?: unknown } }).data.portalUrl
    if (typeof portalUrl !== 'string' || !portalUrl.trim()) {
      throw invalidResponseFetchFailure(url, response.status, 'missing_portal_url')
    }
    flowOk('Subscription', '创建 portal-session', startedAt, {})
    return portalUrl.trim()
  } catch (error) {
    const classified = error instanceof FetchFailureError ? error : classifyFetchFailure(error, url)
    flowFail('Subscription', '创建 portal-session', startedAt, classified)
    throw classified
  }
}
