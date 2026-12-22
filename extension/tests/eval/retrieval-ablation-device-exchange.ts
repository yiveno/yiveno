/**
 * 消融 runner：Supabase JWT → Worker device token（ydt_）兑换。
 *
 * 依据：Worker `POST /api/auth/device-register`（mode=website_connect）
 * 经 Bearer JWT 鉴权后签发 ydt_（见 worker/src/services/auth/device-register.ts）。
 * 扩展 API / embed 仅认 ydt_/ytt_；裸 JWT → 401 unsupported_bearer。
 */

/** 与 worker `isDeviceTokenFormat` 对齐（ydt_ + 64 hex）。 */
export function isYdtDeviceTokenFormat(token: string): boolean {
  return /^ydt_[0-9a-f]{64}$/i.test(token)
}

export type DeviceRegisterExchangeOk = {
  ok: true
  deviceToken: string
  deviceId: string
  userId: string
}

export type DeviceRegisterExchangeFail = {
  ok: false
  detail: string
}

/**
 * 解析 device-register 成功 JSON（不落盘、不日志 token）。
 * 期望：`{ success: true, data: { deviceToken, deviceId, userId, ... } }`
 */
export function parseDeviceRegisterSuccessBody(
  body: unknown
): DeviceRegisterExchangeOk | DeviceRegisterExchangeFail {
  if (typeof body !== 'object' || body === null) {
    return { ok: false, detail: 'device_register_invalid_body' }
  }
  const root = body as {
    success?: unknown
    error?: unknown
    data?: unknown
  }
  if (root.success !== true || typeof root.data !== 'object' || root.data === null) {
    const err =
      typeof root.error === 'string' && root.error.trim()
        ? root.error.trim()
        : 'device_register_not_success'
    return { ok: false, detail: err }
  }
  const data = root.data as {
    deviceToken?: unknown
    deviceId?: unknown
    userId?: unknown
  }
  const deviceToken = typeof data.deviceToken === 'string' ? data.deviceToken.trim() : ''
  const deviceId = typeof data.deviceId === 'string' ? data.deviceId.trim() : ''
  const userId = typeof data.userId === 'string' ? data.userId.trim() : ''
  if (!deviceToken || !isYdtDeviceTokenFormat(deviceToken)) {
    return { ok: false, detail: 'device_register_missing_or_invalid_ydt' }
  }
  if (!deviceId || !userId) {
    return { ok: false, detail: 'device_register_missing_deviceId_or_userId' }
  }
  return { ok: true, deviceToken, deviceId, userId }
}

/**
 * JWT Bearer → POST /api/auth/device-register（website_connect）→ ydt_。
 * 仅应打本机 Worker（调用方保证 apiBase 为 localhost）。
 */
export async function exchangeSupabaseJwtForDeviceToken(
  apiBase: string,
  supabaseAccessToken: string
): Promise<DeviceRegisterExchangeOk | DeviceRegisterExchangeFail> {
  const base = apiBase.replace(/\/+$/u, '')
  let response: Response
  try {
    response = await fetch(`${base}/api/auth/device-register`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${supabaseAccessToken}`,
        'content-type': 'application/json'
      },
      body: JSON.stringify({
        mode: 'website_connect',
        deviceLabel: 'retrieval-ablation-local',
        platform: 'eval',
        installId: 'retrieval-ablation-local'
      })
    })
  } catch (err) {
    return {
      ok: false,
      detail: `device_register_fetch_failed:${err instanceof Error ? err.message : String(err)}`
    }
  }

  const body: unknown = await response.json().catch(() => null)
  if (!response.ok) {
    const err =
      typeof body === 'object' &&
      body !== null &&
      'error' in body &&
      typeof (body as { error: unknown }).error === 'string'
        ? (body as { error: string }).error
        : `http_${response.status}`
    return { ok: false, detail: `device_register_http_${response.status}:${err}` }
  }
  return parseDeviceRegisterSuccessBody(body)
}
