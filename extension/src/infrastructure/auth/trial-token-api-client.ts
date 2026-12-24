/**
 * Worker `POST /api/auth/trial-token` 客户端。
 */

import { z } from 'zod'

import { parseWorkerErrorResponse, WorkerApiError } from '@/infrastructure/ai/worker-api-error'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { WORKER_ROUTES } from '@yiveno/types'

function getApiBaseUrl(): string {
  const fromEnv = import.meta.env.VITE_API_BASE_URL?.trim()
  return fromEnv ? fromEnv.replace(/\/$/, '') : 'http://localhost:8787'
}

const TrialTokenIssueDataSchema = z.object({
  trialToken: z.string().min(1),
  installId: z.string().uuid(),
  createdAt: z.string().min(1),
  reused: z.boolean(),
  hostedLimit: z.number().int().nonnegative(),
  embedLimit: z.number().int().nonnegative(),
  hostedUsed: z.number().int().nonnegative(),
  embedUsed: z.number().int().nonnegative()
})

export type TrialTokenIssueData = z.infer<typeof TrialTokenIssueDataSchema>

/**
 * 向 Worker 申请或幂等重取试用令牌。
 */
export async function issueTrialTokenFromWorker(input: {
  installId: string
  turnstileToken: string
}): Promise<TrialTokenIssueData> {
  const url = `${getApiBaseUrl()}${WORKER_ROUTES.AUTH_TRIAL_TOKEN}`
  const startedAt = flowStart('Auth', '签发试用令牌')
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        installId: input.installId,
        turnstileToken: input.turnstileToken
      })
    })
    const body: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      const error = parseWorkerErrorResponse(response, body, url)
      flowFail('Auth', '签发试用令牌', startedAt, error)
      throw error
    }
    const envelope = body as { success?: unknown; data?: unknown }
    if (envelope?.success !== true) {
      const error = new WorkerApiError('trial_token_invalid_response', {
        detail: 'success≠true',
        status: response.status,
        url,
        failureKind: 'http'
      })
      flowFail('Auth', '签发试用令牌', startedAt, error)
      throw error
    }
    const parsed = TrialTokenIssueDataSchema.safeParse(envelope.data)
    if (!parsed.success) {
      const error = new WorkerApiError('trial_token_invalid_shape', {
        detail: parsed.error.message,
        status: response.status,
        url,
        failureKind: 'http'
      })
      flowFail('Auth', '签发试用令牌', startedAt, error)
      throw error
    }
    flowOk('Auth', '签发试用令牌', startedAt, {
      reused: parsed.data.reused,
      hostedUsed: parsed.data.hostedUsed,
      embedUsed: parsed.data.embedUsed
    })
    return parsed.data
  } catch (error) {
    if (error instanceof WorkerApiError) throw error
    flowFail('Auth', '签发试用令牌', startedAt, error)
    throw error
  }
}
