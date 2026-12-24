/**
 * Worker 订阅状态 HTTP 客户端（仅 Background）。
 */

import type { SubscriptionSnapshot } from '@/core/identity/subscription-snapshot'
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

type ApiSubscriptionData = {
  isPro: boolean
  tier: SubscriptionSnapshot['tier']
  status: SubscriptionSnapshot['status']
  currentPeriodEnd: string | null
  cancelAtPeriodEnd: boolean
  /** 旧 Worker 可缺；缺失按未知 null */
  planId?: SubscriptionSnapshot['planId']
}

/**
 * GET /api/account/subscription — 需 Supabase Bearer。
 */
export async function fetchRemoteSubscriptionStatus(
  accessToken: string
): Promise<Omit<SubscriptionSnapshot, 'fetchedAt'>> {
  const startedAt = flowStart('Subscription', '拉取云端订阅')
  const url = `${getApiBaseUrl()}${WORKER_ROUTES.ACCOUNT_SUBSCRIPTION}`
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json'
      }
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
      !('success' in body) ||
      (body as { success: unknown }).success !== true ||
      !('data' in body)
    ) {
      throw invalidResponseFetchFailure(url, response.status, 'invalid_subscription_response')
    }
    const data = (body as { data: ApiSubscriptionData }).data
    flowOk('Subscription', '拉取云端订阅', startedAt, {
      isPro: data.isPro,
      tier: data.tier
    })
    return {
      isPro: Boolean(data.isPro),
      tier: data.tier,
      status: data.status,
      currentPeriodEnd: data.currentPeriodEnd,
      cancelAtPeriodEnd: Boolean(data.cancelAtPeriodEnd),
      // 旧 Worker 无此字段 → null（通用 Pro 文案；绝不猜月付/年付）
      planId: data.planId ?? null
    }
  } catch (error) {
    const classified = error instanceof FetchFailureError ? error : classifyFetchFailure(error, url)
    flowFail('Subscription', '拉取云端订阅', startedAt, classified)
    throw classified
  }
}
