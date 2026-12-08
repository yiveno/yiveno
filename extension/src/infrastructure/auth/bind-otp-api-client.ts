/**
 * Worker 绑定 OTP 客户端（仅 Background）。
 * `POST /api/auth/bind-code` · `bind-verify` · `claim-by-otp`；device Bearer。
 * 绝不 log 验证码 / claimToken / device token；邮箱仅掩码。
 */

import {
  normalizeUninstallRevokeToken,
  type DeviceRegisterResponseData
} from '@/infrastructure/auth/device-register-api-client'
import { getDeviceLabelAndPlatform } from '@/infrastructure/auth/device-label'
import { getOrCreateExtensionInstallId } from '@/infrastructure/auth/extension-install-id'
import { maskEmailForLog } from '@/infrastructure/auth/promote-anonymous-api-client'
import { classifyFetchFailure, type FetchFailureKind } from '@/infrastructure/logging/fetch-failure'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'

function getApiBaseUrl(): string {
  const fromEnv = import.meta.env.VITE_API_BASE_URL?.trim()
  return fromEnv ? fromEnv.replace(/\/$/, '') : 'http://localhost:8787'
}

function readApiError(body: unknown, fallback: string): string {
  if (
    typeof body === 'object' &&
    body !== null &&
    'error' in body &&
    typeof (body as { error: unknown }).error === 'string'
  ) {
    return (body as { error: string }).error
  }
  return fallback
}

export type BindBranch = 'promote' | 'claim'

type ApiFailFields = {
  ok: false
  status: number
  error: string
  failureKind?: FetchFailureKind
  url?: string
}

export type RequestBindCodeApiResult = { ok: true } | ApiFailFields

export type VerifyBindCodeApiResult =
  | {
      ok: true
      data: { branch: BindBranch; claimToken: string }
    }
  | (ApiFailFields & {
      remainingAttempts?: number
    })

export type ClaimByOtpApiResult = { ok: true; data: DeviceRegisterResponseData } | ApiFailFields

/** POST /api/auth/bind-code */
export async function requestBindCodeApi(input: {
  deviceToken: string
  email: string
  turnstileToken: string
  locale: 'en' | 'zh'
}): Promise<RequestBindCodeApiResult> {
  const startedAt = flowStart('Auth', 'bind-code')
  const url = `${getApiBaseUrl()}/api/auth/bind-code`
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${input.deviceToken}`
      },
      body: JSON.stringify({
        email: input.email,
        turnstileToken: input.turnstileToken,
        locale: input.locale
      })
    })
    const body: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      const error = readApiError(body, `http_${response.status}`)
      flowFail('Auth', 'bind-code', startedAt, new Error(error), {
        status: response.status,
        url,
        failureKind: 'http',
        emailMasked: maskEmailForLog(input.email)
      })
      return { ok: false, status: response.status, error, failureKind: 'http', url }
    }
    flowOk('Auth', 'bind-code', startedAt, {
      emailMasked: maskEmailForLog(input.email)
    })
    return { ok: true }
  } catch (error) {
    const classified = classifyFetchFailure(error, url)
    const message = error instanceof Error ? error.message : 'bind_code_network'
    flowFail('Auth', 'bind-code', startedAt, classified, {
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

/** POST /api/auth/bind-verify → `{ branch, claimToken }` */
export async function verifyBindCodeApi(input: {
  deviceToken: string
  email: string
  code: string
}): Promise<VerifyBindCodeApiResult> {
  const startedAt = flowStart('Auth', 'bind-verify')
  const url = `${getApiBaseUrl()}/api/auth/bind-verify`
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${input.deviceToken}`
      },
      body: JSON.stringify({
        email: input.email,
        code: input.code
      })
    })
    const body: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      const error = readApiError(body, `http_${response.status}`)
      const remainingAttempts =
        typeof body === 'object' &&
        body !== null &&
        'remainingAttempts' in body &&
        typeof (body as { remainingAttempts: unknown }).remainingAttempts === 'number'
          ? (body as { remainingAttempts: number }).remainingAttempts
          : undefined
      flowFail('Auth', 'bind-verify', startedAt, new Error(error), {
        status: response.status,
        url,
        failureKind: 'http',
        emailMasked: maskEmailForLog(input.email),
        ...(remainingAttempts !== undefined ? { remainingAttempts } : {})
      })
      return {
        ok: false,
        status: response.status,
        error,
        failureKind: 'http',
        url,
        ...(remainingAttempts !== undefined ? { remainingAttempts } : {})
      }
    }
    if (
      typeof body !== 'object' ||
      body === null ||
      (body as { success?: unknown }).success !== true ||
      typeof (body as { data?: unknown }).data !== 'object' ||
      (body as { data?: unknown }).data === null
    ) {
      flowFail('Auth', 'bind-verify', startedAt, new Error('invalid_bind_verify_response'), {
        status: response.status,
        url,
        failureKind: 'invalid_response'
      })
      return {
        ok: false,
        status: 500,
        error: 'invalid_bind_verify_response',
        failureKind: 'invalid_response',
        url
      }
    }
    const data = (body as { data: { branch: unknown; claimToken: unknown } }).data
    if (
      (data.branch !== 'promote' && data.branch !== 'claim') ||
      typeof data.claimToken !== 'string' ||
      !data.claimToken
    ) {
      flowFail('Auth', 'bind-verify', startedAt, new Error('invalid_bind_verify_data'), {
        status: 500,
        url,
        failureKind: 'invalid_response'
      })
      return {
        ok: false,
        status: 500,
        error: 'invalid_bind_verify_data',
        failureKind: 'invalid_response',
        url
      }
    }
    flowOk('Auth', 'bind-verify', startedAt, {
      emailMasked: maskEmailForLog(input.email),
      branch: data.branch
    })
    return {
      ok: true,
      data: { branch: data.branch, claimToken: data.claimToken }
    }
  } catch (error) {
    const classified = classifyFetchFailure(error, url)
    const message = error instanceof Error ? error.message : 'bind_verify_network'
    flowFail('Auth', 'bind-verify', startedAt, classified, {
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

/**
 * POST /api/auth/claim-by-otp
 * deviceLabel/platform 复用 AN6 helper；失败原样透传。
 */
export async function claimByOtpApi(input: {
  deviceToken: string
  claimToken: string
  deviceLabel?: string
  platform?: string
}): Promise<ClaimByOtpApiResult> {
  const startedAt = flowStart('Auth', 'claim-by-otp')
  const url = `${getApiBaseUrl()}/api/auth/claim-by-otp`
  try {
    // browserVersion 始终从 helper 取；显式 label/platform 分支不得丢掉版本字段
    const helperLabels = getDeviceLabelAndPlatform()
    const labels =
      input.deviceLabel !== undefined || input.platform !== undefined
        ? { deviceLabel: input.deviceLabel ?? '', platform: input.platform ?? '' }
        : { deviceLabel: helperLabels.deviceLabel, platform: helperLabels.platform }
    const browserVersion = helperLabels.browserVersion
    const installId = await getOrCreateExtensionInstallId()
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${input.deviceToken}`
      },
      body: JSON.stringify({
        claimToken: input.claimToken,
        installId,
        ...(labels.deviceLabel ? { deviceLabel: labels.deviceLabel } : {}),
        ...(labels.platform ? { platform: labels.platform } : {}),
        ...(browserVersion ? { browserVersion } : {})
      })
    })
    const body: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      const error = readApiError(body, `http_${response.status}`)
      flowFail('Auth', 'claim-by-otp', startedAt, new Error(error), {
        status: response.status,
        url,
        failureKind: 'http'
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
      flowFail('Auth', 'claim-by-otp', startedAt, new Error('invalid_claim_response'), {
        status: response.status,
        url,
        failureKind: 'invalid_response'
      })
      return {
        ok: false,
        status: 500,
        error: 'invalid_claim_response',
        failureKind: 'invalid_response',
        url
      }
    }
    const data = (body as { data: DeviceRegisterResponseData }).data
    if (
      typeof data.deviceToken !== 'string' ||
      typeof data.deviceId !== 'string' ||
      typeof data.userId !== 'string' ||
      typeof data.isAnonymous !== 'boolean'
    ) {
      flowFail('Auth', 'claim-by-otp', startedAt, new Error('invalid_claim_data'), {
        status: 500,
        url,
        failureKind: 'invalid_response'
      })
      return {
        ok: false,
        status: 500,
        error: 'invalid_claim_data',
        failureKind: 'invalid_response',
        url
      }
    }
    const normalized: DeviceRegisterResponseData = {
      ...data,
      uninstallRevokeToken: normalizeUninstallRevokeToken(
        (data as { uninstallRevokeToken?: unknown }).uninstallRevokeToken
      )
    }
    flowOk('Auth', 'claim-by-otp', startedAt, {
      userId: normalized.userId,
      deviceId: normalized.deviceId
    })
    return { ok: true, data: normalized }
  } catch (error) {
    const classified = classifyFetchFailure(error, url)
    const message = error instanceof Error ? error.message : 'claim_network'
    flowFail('Auth', 'claim-by-otp', startedAt, classified, {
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
