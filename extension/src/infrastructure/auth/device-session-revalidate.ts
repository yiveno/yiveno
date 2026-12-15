/**
 * 设备会话存活校验：轻量 GET /api/account/subscription（deviceAuth）。
 * 401 → invalid；其它错误 / 超时 → uncertain（不断登录）。无 refresh、无租约。
 */

import type { DeviceSession } from '@/core/identity/device-session'
import { maskDeviceTokenForLog } from '@/core/identity/device-session'
import { getSessionEpoch } from '@/core/identity/session-epoch'
import {
  markAuthValidatedNow,
  shouldRevalidateAuthSession
} from '@/infrastructure/auth/auth-validation-timestamp'
import { shouldDiscardStaleEpochWrite } from '@/infrastructure/auth/session-epoch-guard'
import {
  classifyFetchFailure,
  type FetchFailureKind,
  sanitizeUrlForLog
} from '@/infrastructure/logging/fetch-failure'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'

export type DeviceRevalidateResult =
  | { status: 'skipped' }
  | { status: 'valid'; session: DeviceSession }
  | { status: 'invalid'; reason: string }
  | { status: 'uncertain'; reason: string }

/** probe fetch 超时上限（ms）；超时判 uncertain，保留登录态 */
export const DEVICE_SESSION_PROBE_TIMEOUT_MS = 3000

/** 扩展实际调用的 Worker 基址（Connect probe 回传官网，避免跨环境签令牌）。 */
export function getExtensionApiBaseUrl(): string {
  const fromEnv = import.meta.env.VITE_API_BASE_URL?.trim()
  return fromEnv ? fromEnv.replace(/\/$/, '') : 'http://localhost:8787'
}

let deviceRevalidateInflight: {
  deviceToken: string
  promise: Promise<DeviceRevalidateResult>
} | null = null

function isAbortError(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false
  }
  const name = 'name' in error ? String((error as { name?: unknown }).name) : ''
  return name === 'AbortError' || name === 'TimeoutError'
}

/** 轻量探测 device token 是否仍被当前 API 基址接受（401 → invalid）。 */
export async function probeDeviceSessionAlive(deviceToken: string): Promise<{
  kind: 'alive' | 'invalid' | 'uncertain'
  reason: string
  failureKind?: FetchFailureKind
  url?: string
}> {
  const url = sanitizeUrlForLog(`${getExtensionApiBaseUrl()}/api/account/subscription`)
  const controller = new AbortController()
  const timer = setTimeout(() => {
    controller.abort()
  }, DEVICE_SESSION_PROBE_TIMEOUT_MS)
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: {
        authorization: `Bearer ${deviceToken}`,
        'content-type': 'application/json'
      },
      signal: controller.signal
    })
    if (response.status === 401) {
      return { kind: 'invalid', reason: 'device_token_unauthorized', failureKind: 'http', url }
    }
    // 残留匿名 device（Worker 遗留 isAnonymousAtIssue）→ 403；按 invalid 清会话
    if (response.status === 403) {
      const body = (await response.json().catch(() => null)) as { error?: unknown } | null
      if (body?.error === 'anonymous_not_allowed') {
        return {
          kind: 'invalid',
          reason: 'anonymous_not_allowed',
          failureKind: 'http',
          url
        }
      }
      return {
        kind: 'uncertain',
        reason: 'http_403',
        failureKind: 'http',
        url
      }
    }
    if (!response.ok) {
      return {
        kind: 'uncertain',
        reason: `http_${response.status}`,
        failureKind: 'http',
        url
      }
    }
    return { kind: 'alive', reason: 'ok' }
  } catch (error) {
    if (isAbortError(error) || controller.signal.aborted) {
      return {
        kind: 'uncertain',
        reason: 'device_probe_timeout',
        failureKind: 'timeout',
        url
      }
    }
    const classified = classifyFetchFailure(error, url)
    return {
      kind: 'uncertain',
      reason: error instanceof Error ? error.message : 'device_probe_threw',
      failureKind: classified.failureKind,
      url: classified.url
    }
  } finally {
    clearTimeout(timer)
  }
}

async function runRevalidateDeviceSession(session: DeviceSession): Promise<DeviceRevalidateResult> {
  const startedAt = flowStart('Auth', 'revalidate device session')
  const epochAtStart = getSessionEpoch()
  const probe = await probeDeviceSessionAlive(session.deviceToken)
  if (probe.kind === 'alive') {
    if (!shouldDiscardStaleEpochWrite('mark_auth_validated', epochAtStart)) {
      await markAuthValidatedNow()
    }
    flowOk('Auth', 'revalidate device session', startedAt, {
      userId: session.userId,
      deviceId: session.deviceId,
      tokenSuffix: maskDeviceTokenForLog(session.deviceToken)
    })
    return { status: 'valid', session }
  }
  if (probe.kind === 'invalid') {
    if (!shouldDiscardStaleEpochWrite('mark_auth_validated_invalid', epochAtStart)) {
      await markAuthValidatedNow()
    }
    flowFail('Auth', 'revalidate device session', startedAt, new Error(probe.reason), {
      outcome: 'invalid',
      deviceId: session.deviceId,
      ...(probe.url !== undefined ? { url: probe.url } : {}),
      ...(probe.failureKind !== undefined ? { failureKind: probe.failureKind } : {})
    })
    return { status: 'invalid', reason: probe.reason }
  }
  logger.warn('Auth', 'revalidate device session：瞬时失败，保留登录态', {
    reason: probe.reason,
    deviceId: session.deviceId,
    ...(probe.url !== undefined ? { url: probe.url } : {}),
    ...(probe.failureKind !== undefined ? { failureKind: probe.failureKind } : {})
  })
  flowFail('Auth', 'revalidate device session', startedAt, new Error(probe.reason), {
    outcome: 'uncertain',
    ...(probe.url !== undefined ? { url: probe.url } : {}),
    ...(probe.failureKind !== undefined ? { failureKind: probe.failureKind } : {})
  })
  return { status: 'uncertain', reason: probe.reason }
}

/**
 * 节流后探测 device token 是否仍有效。
 * 与旧 Supabase revalidate 共用 AUTH_LAST_VALIDATED_AT 节流键。
 */
export async function revalidateDeviceSession(
  session: DeviceSession,
  options: { force?: boolean } = {}
): Promise<DeviceRevalidateResult> {
  if (!options.force && !(await shouldRevalidateAuthSession())) {
    return { status: 'skipped' }
  }

  const token = session.deviceToken
  if (deviceRevalidateInflight && deviceRevalidateInflight.deviceToken === token) {
    return deviceRevalidateInflight.promise
  }

  const promise = runRevalidateDeviceSession(session).finally(() => {
    if (deviceRevalidateInflight?.promise === promise) {
      deviceRevalidateInflight = null
    }
  })
  deviceRevalidateInflight = { deviceToken: token, promise }
  return promise
}
