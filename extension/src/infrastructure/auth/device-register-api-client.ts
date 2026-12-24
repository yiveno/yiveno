/**
 * Worker 设备撤销 HTTP 客户端（仅 Background）。
 * 批 D：session_exchange 客户端已删；官网 website_connect 在 website 包。
 */

import { maskDeviceTokenForLog, type DeviceSession } from '@/core/identity/device-session'
import { classifyFetchFailure } from '@/infrastructure/logging/fetch-failure'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'
import { WORKER_ROUTES } from '@yiveno/types'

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

/** 将 Worker 响应落成 DeviceSession（本机 createdAt）。 */
export function deviceSessionFromRegisterData(
  data: DeviceRegisterResponseData,
  createdAt: string = new Date().toISOString()
): DeviceSession {
  return {
    deviceToken: data.deviceToken,
    deviceId: data.deviceId,
    userId: data.userId,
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
  const url = `${getApiBaseUrl()}${WORKER_ROUTES.AUTH_DEVICE_REVOKE_SELF}`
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
