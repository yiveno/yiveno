/**
 * Worker 设备列表 / 改名 / 撤销 HTTP 客户端（仅 Background）。
 * 路径与官网 account-devices 对齐；Bearer 走正式 device token。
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

/** 账户设备行（与 Worker / 官网 shape 对齐）。 */
export type AccountDeviceRow = {
  deviceId: string
  name: string
  platform: string
  lastSeenAt: string
  createdAt: string
  extensionId: string | null
  browserVersion: string | null
}

/** Bearer；GET 不带 Content-Type（与官网 account-devices 对齐，避免无体 GET 触发多余预检）。 */
function authHeaders(accessToken: string, withJsonContentType: boolean): HeadersInit {
  const headers: Record<string, string> = {
    authorization: `Bearer ${accessToken.trim()}`
  }
  if (withJsonContentType) {
    headers['content-type'] = 'application/json'
  }
  return headers
}

function readOptionalNullableString(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function parseDevice(raw: unknown): AccountDeviceRow | null {
  if (typeof raw !== 'object' || raw === null) return null
  const row = raw as Record<string, unknown>
  if (
    typeof row.deviceId !== 'string' ||
    typeof row.name !== 'string' ||
    typeof row.platform !== 'string' ||
    typeof row.lastSeenAt !== 'string' ||
    typeof row.createdAt !== 'string'
  ) {
    return null
  }
  return {
    deviceId: row.deviceId,
    name: row.name,
    platform: row.platform,
    lastSeenAt: row.lastSeenAt,
    createdAt: row.createdAt,
    extensionId: readOptionalNullableString(row.extensionId),
    browserVersion: readOptionalNullableString(row.browserVersion)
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

/** GET /api/auth/devices */
export async function fetchAccountDevices(accessToken: string): Promise<AccountDeviceRow[]> {
  const startedAt = flowStart('Account', '拉取设备列表')
  const url = `${getApiBaseUrl()}${WORKER_ROUTES.AUTH_DEVICES}`
  try {
    const response = await fetch(url, {
      method: 'GET',
      headers: authHeaders(accessToken, false)
    })
    const body: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      throw httpFetchFailure(url, response.status, readErrorCode(body, response.status))
    }
    if (
      typeof body !== 'object' ||
      body === null ||
      (body as { success?: unknown }).success !== true ||
      typeof (body as { data?: unknown }).data !== 'object' ||
      (body as { data: unknown }).data === null
    ) {
      throw invalidResponseFetchFailure(url, response.status, 'invalid_devices_response')
    }
    const rawList = (body as { data: { devices?: unknown } }).data.devices
    if (!Array.isArray(rawList)) {
      throw invalidResponseFetchFailure(url, response.status, 'invalid_devices_list')
    }
    const devices: AccountDeviceRow[] = []
    for (const item of rawList) {
      const parsed = parseDevice(item)
      if (parsed) devices.push(parsed)
    }
    flowOk('Account', '拉取设备列表', startedAt, { count: devices.length })
    return devices
  } catch (error) {
    const classified = error instanceof FetchFailureError ? error : classifyFetchFailure(error, url)
    flowFail('Account', '拉取设备列表', startedAt, classified)
    throw classified
  }
}

/** POST /api/auth/device-rename */
export async function renameAccountDeviceRemote(
  accessToken: string,
  deviceId: string,
  name: string
): Promise<AccountDeviceRow | null> {
  const startedAt = flowStart('Account', '改设备名')
  const url = `${getApiBaseUrl()}${WORKER_ROUTES.AUTH_DEVICE_RENAME}`
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: authHeaders(accessToken, true),
      body: JSON.stringify({ deviceId: deviceId.trim(), name: name.trim() })
    })
    const body: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      throw httpFetchFailure(url, response.status, readErrorCode(body, response.status))
    }
    const device =
      typeof body === 'object' &&
      body !== null &&
      typeof (body as { data?: unknown }).data === 'object' &&
      (body as { data: unknown }).data !== null
        ? parseDevice((body as { data: { device?: unknown } }).data.device)
        : null
    flowOk('Account', '改设备名', startedAt, { deviceId: deviceId.trim() })
    return device
  } catch (error) {
    const classified = error instanceof FetchFailureError ? error : classifyFetchFailure(error, url)
    flowFail('Account', '改设备名', startedAt, classified)
    throw classified
  }
}

/** POST /api/auth/device-revoke */
export async function revokeAccountDeviceRemote(
  accessToken: string,
  deviceId: string
): Promise<void> {
  const startedAt = flowStart('Account', '撤销设备')
  const url = `${getApiBaseUrl()}${WORKER_ROUTES.AUTH_DEVICE_REVOKE}`
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: authHeaders(accessToken, true),
      body: JSON.stringify({ deviceId: deviceId.trim() })
    })
    const body: unknown = await response.json().catch(() => null)
    if (!response.ok) {
      throw httpFetchFailure(url, response.status, readErrorCode(body, response.status))
    }
    flowOk('Account', '撤销设备', startedAt, { deviceId: deviceId.trim() })
  } catch (error) {
    const classified = error instanceof FetchFailureError ? error : classifyFetchFailure(error, url)
    flowFail('Account', '撤销设备', startedAt, classified)
    throw classified
  }
}
