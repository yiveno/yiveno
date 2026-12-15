/**
 * GET /api/account/context — Background 专用。
 * 被动读零 Dodo；仅 reconcile=1 才对账（与订阅读端点一致）。
 */

import {
  AccountContextDataSchema,
  type AccountContextData
} from '@/core/data-service/account-context'
import { getDataResourceCatalogEntry } from '@/core/data-service/resource-catalog'
import {
  classifyFetchFailure,
  FetchFailureError,
  httpFetchFailure,
  invalidResponseFetchFailure
} from '@/infrastructure/logging/fetch-failure'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { getDataServiceApiEnv } from '@/infrastructure/data-service/api-env'

export class AccountContextHttpError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string) {
    super(code)
    this.name = 'AccountContextHttpError'
    this.status = status
    this.code = code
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

/**
 * 拉取账号上下文。未登记资源路径时抛错（防御）。
 */
export async function fetchAccountContext(
  accessToken: string,
  options?: { reconcile?: boolean }
): Promise<AccountContextData> {
  const catalog = getDataResourceCatalogEntry('account.context')
  if (!catalog?.workerPath) {
    throw new Error('account.context_not_registered')
  }
  const startedAt = flowStart('Account', '拉取账号上下文')
  const base = getDataServiceApiEnv()
  const reconcile = options?.reconcile === true
  const url = `${base}${catalog.workerPath}${reconcile ? '?reconcile=1' : ''}`
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        authorization: `Bearer ${accessToken.trim()}`,
        'content-type': 'application/json'
      }
    })
    const body: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      const code = readErrorCode(body, response.status)
      if (response.status === 401 || response.status === 403) {
        throw new AccountContextHttpError(response.status, code)
      }
      throw httpFetchFailure(url, response.status, code)
    }
    if (
      typeof body !== 'object' ||
      body === null ||
      (body as { success?: unknown }).success !== true ||
      typeof (body as { data?: unknown }).data !== 'object' ||
      (body as { data: unknown }).data === null
    ) {
      throw invalidResponseFetchFailure(url, response.status, 'invalid_account_context_response')
    }
    const parsed = AccountContextDataSchema.safeParse((body as { data: unknown }).data)
    if (!parsed.success) {
      throw invalidResponseFetchFailure(url, response.status, 'invalid_account_context_schema')
    }
    flowOk('Account', '拉取账号上下文', startedAt, {
      identityValid: parsed.data.identity.valid,
      hasSubscription: parsed.data.subscription !== null,
      hasPreferredName: parsed.data.preferredName !== null,
      reconcile
    })
    return parsed.data
  } catch (error) {
    if (error instanceof AccountContextHttpError) {
      flowFail('Account', '拉取账号上下文', startedAt, error)
      throw error
    }
    const classified = error instanceof FetchFailureError ? error : classifyFetchFailure(error, url)
    flowFail('Account', '拉取账号上下文', startedAt, classified)
    throw classified
  }
}
