/**
 * 官网用当前 Supabase access 调 Worker `device-register`（mode=website_connect）。
 * 取代旧 `mint-extension-session`（extension-session 已 410）。
 */

import { getDeviceLabelAndPlatform } from './device-label'
import { WORKER_ROUTES } from '@yiveno/types'

const API_BASE = (import.meta.env.PUBLIC_API_BASE_URL || 'https://api.yiveno.com').replace(
  /\/$/,
  ''
)

/** 与 Worker `DeviceRegisterSuccess` 对齐。 */
export type RegisteredDeviceFromWebsite = {
  deviceToken: string
  deviceId: string
  userId: string
  email: string | null
  displayName: string | null
  avatarUrl: string | null
  uninstallRevokeToken: string | null
}

export type RegisterDeviceFromWebsiteResult =
  | { status: 'ok'; data: RegisteredDeviceFromWebsite }
  | { status: 'unauthorized'; error: string }
  | { status: 'failed'; error: string; httpStatus?: number }

type RegisterApiData = {
  deviceToken?: unknown
  deviceId?: unknown
  userId?: unknown
  email?: unknown
  displayName?: unknown
  avatarUrl?: unknown
  uninstallRevokeToken?: unknown
}

function readNullableString(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null
  }
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function resolveRegisterApiBase(apiBaseUrl?: string): string {
  const trimmed = apiBaseUrl?.trim()
  return trimmed ? trimmed.replace(/\/$/, '') : API_BASE
}

/**
 * POST /api/auth/device-register · website_connect。
 * Bearer = 官网 access；成功返回 register data。
 * 可选 `apiBaseUrl`：按扩展 probe 回传基址注册（防跨环境死令牌）。
 */
export async function registerDeviceFromWebsite(
  websiteAccessToken: string,
  options: { extensionId?: string; installId?: string; apiBaseUrl?: string } = {}
): Promise<RegisterDeviceFromWebsiteResult> {
  const token = websiteAccessToken.trim()
  if (!token) {
    return { status: 'failed', error: 'missing_website_access_token' }
  }

  // P1-14：关页快速失败 — pagehide 立刻 abort，禁干等默认超长
  const pageAbort = new AbortController()
  const onPageHide = (): void => {
    pageAbort.abort()
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('pagehide', onPageHide, { once: true })
  }

  try {
    const { deviceLabel, platform, browserVersion } = getDeviceLabelAndPlatform()
    const apiBase = resolveRegisterApiBase(options.apiBaseUrl)
    const installId = options.installId?.trim()
    const res = await fetch(`${apiBase}${WORKER_ROUTES.AUTH_DEVICE_REGISTER}`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        mode: 'website_connect',
        ...(options.extensionId?.trim() ? { extensionId: options.extensionId.trim() } : {}),
        ...(installId ? { installId } : {}),
        ...(deviceLabel ? { deviceLabel } : {}),
        ...(platform ? { platform } : {}),
        ...(browserVersion ? { browserVersion } : {})
      }),
      signal: pageAbort.signal
    })

    const body = (await res.json().catch(() => null)) as {
      success?: unknown
      data?: RegisterApiData
      error?: unknown
    } | null

    if (res.status === 401) {
      const error =
        typeof body?.error === 'string' && body.error.trim() ? body.error.trim() : 'unauthorized'
      console.warn('[RegisterDevice] 401 官网会话无效', { error })
      return { status: 'unauthorized', error }
    }

    if (!res.ok) {
      const error =
        typeof body?.error === 'string' && body.error.trim()
          ? body.error.trim()
          : `http_${res.status}`
      console.warn('[RegisterDevice] HTTP 失败', { status: res.status, error })
      return { status: 'failed', error, httpStatus: res.status }
    }

    const data = body?.data
    if (
      body?.success !== true ||
      !data ||
      typeof data.deviceToken !== 'string' ||
      data.deviceToken.length < 32 ||
      typeof data.deviceId !== 'string' ||
      typeof data.userId !== 'string'
    ) {
      console.warn('[RegisterDevice] 响应缺字段')
      return { status: 'failed', error: 'invalid_device_register_response', httpStatus: res.status }
    }

    return {
      status: 'ok',
      data: {
        deviceToken: data.deviceToken,
        deviceId: data.deviceId,
        userId: data.userId,
        email: readNullableString(data.email),
        displayName: readNullableString(data.displayName),
        avatarUrl: readNullableString(data.avatarUrl),
        uninstallRevokeToken: readNullableString(data.uninstallRevokeToken)
      }
    }
  } catch (error) {
    // 关页 abort → page_closed；其它网络失败 ≠ 扩展未装
    if ((error instanceof Error && error.name === 'AbortError') || pageAbort.signal.aborted) {
      console.warn('[RegisterDevice] Connect 页已关，快速失败')
      return { status: 'failed', error: 'page_closed' }
    }
    console.warn('[RegisterDevice] fetch failed', error)
    return { status: 'failed', error: 'api_unreachable' }
  } finally {
    if (typeof window !== 'undefined') {
      window.removeEventListener('pagehide', onPageHide)
    }
  }
}

/**
 * handoff 失败时尽力撤刚发的 device token（防幽灵设备行）。
 * 用 register 响应里的 deviceToken 调 device-revoke-self；失败不抛。
 */
export async function rollbackIssuedDeviceToken(
  deviceToken: string | undefined,
  apiBaseUrl?: string
): Promise<boolean> {
  const trimmed = typeof deviceToken === 'string' ? deviceToken.trim() : ''
  if (!trimmed) {
    return false
  }
  try {
    const apiBase = resolveRegisterApiBase(apiBaseUrl)
    const res = await fetch(`${apiBase}${WORKER_ROUTES.AUTH_DEVICE_REVOKE_SELF}`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${trimmed}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({})
    })
    if (!res.ok) {
      console.warn('[RegisterDevice] 回滚 device token HTTP 非成功', { status: res.status })
      return false
    }
    console.warn('[RegisterDevice] 已回滚未 handoff 的 device token')
    return true
  } catch (error) {
    console.warn('[RegisterDevice] 回滚 device token 失败', error)
    return false
  }
}
