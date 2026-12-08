/**
 * Worker 设备注册 / 本设备撤销 HTTP 客户端（仅 Background）。
 * mode=session_exchange：Bearer = 临时 Supabase access（迁移或匿名 signup 后）。
 */

import { maskDeviceTokenForLog, type DeviceSession } from '@/core/identity/device-session'
import { getDeviceLabelAndPlatform } from '@/infrastructure/auth/device-label'
import { getOrCreateExtensionInstallId } from '@/infrastructure/auth/extension-install-id'
import { classifyFetchFailure, type FetchFailureKind } from '@/infrastructure/logging/fetch-failure'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'

function getApiBaseUrl(): string {
  const fromEnv = import.meta.env.VITE_API_BASE_URL?.trim()
  return fromEnv ? fromEnv.replace(/\/$/, '') : 'http://localhost:8787'
}

/** Worker `POST /api/auth/device-register` 成功 data。 */
export type DeviceRegisterResponseData = {
  deviceToken: string
  deviceId: string
  userId: string
  email: string | null
  displayName: string | null
  avatarUrl: string | null
  isAnonymous: boolean
  /** 卸载一次性 revoke 票；KV 写失败时为 null */
  uninstallRevokeToken?: string | null
}

/**
 * 规范化 Worker 返回的 uninstallRevokeToken：trim；空或非字符串 → null。
 * 与官网 `register-device-from-website` 口径一致。
 */
export function normalizeUninstallRevokeToken(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

export type DeviceRegisterResult =
  | { ok: true; data: DeviceRegisterResponseData }
  | {
      ok: false
      status: number
      error: string
      failureKind?: FetchFailureKind
      url?: string
    }

/**
 * POST /api/auth/device-register（session_exchange）。
 * 用临时 Supabase access 换 device token；不持久化 Supabase 会话。
 */
export async function registerDeviceViaSessionExchange(
  supabaseAccessToken: string
): Promise<DeviceRegisterResult> {
  const startedAt = flowStart('Auth', 'device-register session_exchange')
  const url = `${getApiBaseUrl()}/api/auth/device-register`
  try {
    const { deviceLabel, platform, browserVersion } = getDeviceLabelAndPlatform()
    const installId = await getOrCreateExtensionInstallId()
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${supabaseAccessToken}`
      },
      body: JSON.stringify({
        mode: 'session_exchange',
        installId,
        ...(deviceLabel ? { deviceLabel } : {}),
        ...(platform ? { platform } : {}),
        ...(browserVersion ? { browserVersion } : {})
      })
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
      flowFail('Auth', 'device-register session_exchange', startedAt, new Error(error), {
        status: response.status,
        url,
        failureKind: 'http'
      })
      return { ok: false, status: response.status, error, failureKind: 'http', url }
    }
    if (
      typeof body !== 'object' ||
      body === null ||
      !('success' in body) ||
      (body as { success: unknown }).success !== true ||
      !('data' in body) ||
      typeof (body as { data: unknown }).data !== 'object' ||
      (body as { data: unknown }).data === null
    ) {
      flowFail(
        'Auth',
        'device-register session_exchange',
        startedAt,
        new Error('invalid_device_register_response'),
        { status: response.status, url, failureKind: 'invalid_response' }
      )
      return {
        ok: false,
        status: 500,
        error: 'invalid_device_register_response',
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
      flowFail(
        'Auth',
        'device-register session_exchange',
        startedAt,
        new Error('invalid_device_register_data'),
        { status: 500, url, failureKind: 'invalid_response' }
      )
      return {
        ok: false,
        status: 500,
        error: 'invalid_device_register_data',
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
    flowOk('Auth', 'device-register session_exchange', startedAt, {
      userId: normalized.userId,
      deviceId: normalized.deviceId,
      isAnonymous: normalized.isAnonymous,
      tokenSuffix: maskDeviceTokenForLog(normalized.deviceToken)
    })
    return { ok: true, data: normalized }
  } catch (error) {
    const classified = classifyFetchFailure(error, url)
    const message = error instanceof Error ? error.message : 'device_register_threw'
    flowFail('Auth', 'device-register session_exchange', startedAt, classified, {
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

/** 将 Worker 响应落成 DeviceSession（本机 createdAt）。 */
export function deviceSessionFromRegisterData(
  data: DeviceRegisterResponseData,
  createdAt: string = new Date().toISOString()
): DeviceSession {
  return {
    deviceToken: data.deviceToken,
    deviceId: data.deviceId,
    userId: data.userId,
    isAnonymous: data.isAnonymous,
    createdAt,
    ...(data.email ? { email: data.email } : {}),
    ...(data.avatarUrl ? { avatarUrl: data.avatarUrl } : {}),
    ...(data.displayName ? { displayName: data.displayName } : {})
  }
}

/**
 * POST /api/auth/device-revoke-self — 撤本设备 token。
 * 失败不抛；调用方尽力而为。
 */
export async function revokeOwnDeviceToken(deviceToken: string): Promise<boolean> {
  const startedAt = flowStart('Auth', 'device-revoke-self')
  const url = `${getApiBaseUrl()}/api/auth/device-revoke-self`
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${deviceToken}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({})
    })
    if (!response.ok) {
      logger.warn('Auth', 'device-revoke-self 失败（不挡退出）', {
        status: response.status,
        url,
        failureKind: 'http',
        tokenSuffix: maskDeviceTokenForLog(deviceToken)
      })
      flowFail('Auth', 'device-revoke-self', startedAt, new Error(`http_${response.status}`), {
        status: response.status,
        url,
        failureKind: 'http'
      })
      return false
    }
    flowOk('Auth', 'device-revoke-self', startedAt, {
      tokenSuffix: maskDeviceTokenForLog(deviceToken)
    })
    return true
  } catch (error) {
    const classified = classifyFetchFailure(error, url)
    logger.warn('Auth', 'device-revoke-self 异常（不挡退出）', classified)
    flowFail('Auth', 'device-revoke-self', startedAt, classified, {
      url: classified.url,
      failureKind: classified.failureKind,
      status: 0
    })
    return false
  }
}
