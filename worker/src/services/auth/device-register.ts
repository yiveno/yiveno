/**
 * POST /api/auth/device-register 业务逻辑（mode：website_connect）。
 * 批 D：session_exchange（legacy auth_session 迁移）已删；C2 已拒匿名 JWT。
 */

import type { Env } from '../../types/env'
import { verifySupabaseAccessToken } from './verify-supabase-access-token'
import {
  BROWSER_VERSION_MAX_LEN,
  getUserMeta,
  issueDeviceToken,
  putUserMeta,
  type UserMetaRecord
} from './device-token-kv'
import {
  createExtensionUninstallRevokeToken,
  putExtensionUninstallRevokeToken
} from './extension-uninstall-revoke-kv'
import { info, warn } from '../../utils/logger'

type DeviceRegisterSuccess = {
  deviceToken: string
  deviceId: string
  userId: string
  email: string | null
  displayName: string | null
  avatarUrl: string | null
  /** 一次性卸载票；失败时为 null（扩展仍可 device-revoke-self） */
  uninstallRevokeToken: string | null
}

type DeviceRegisterFailure = {
  ok: false
  status: 400 | 401 | 403 | 429 | 500 | 503
  error: string
}

export type DeviceRegisterResult = { ok: true; data: DeviceRegisterSuccess } | DeviceRegisterFailure

async function ensureUserMeta(
  env: Env,
  userId: string,
  email: string | null
): Promise<
  { ok: true; meta: UserMetaRecord } | { ok: false; error: 'kv_unavailable' | 'kv_put_failed' }
> {
  const existing = await getUserMeta(env, userId)
  if (existing) {
    const next: UserMetaRecord = {
      updatedAt: new Date().toISOString(),
      ...(email ? { email } : existing.email ? { email: existing.email } : {})
    }
    const put = await putUserMeta(env, userId, next)
    if (!put.ok) return put
    return { ok: true, meta: next }
  }
  const meta: UserMetaRecord = {
    updatedAt: new Date().toISOString(),
    ...(email ? { email } : {})
  }
  const put = await putUserMeta(env, userId, meta)
  if (!put.ok) return put
  return { ok: true, meta }
}

/**
 * 已鉴权用户（website_connect）发 device token。
 * 不挤掉其它设备；不撤销旧 Supabase 会话。
 */
export async function issueForAuthenticatedUser(
  env: Env,
  input: {
    userId: string
    email: string | null
    extensionId?: string | null
    deviceLabel?: string | null
    platform?: string | null
    /** 浏览器主版本（如 131）；非法/空不挡签发 */
    browserVersion?: string | null
    /** 扩展安装 id（同安装替换；非法/缺失不挡签发） */
    installId?: string | null
  }
): Promise<DeviceRegisterResult> {
  const metaEnsured = await ensureUserMeta(env, input.userId, input.email)
  if (!metaEnsured.ok) {
    return { ok: false, status: 503, error: metaEnsured.error }
  }

  const issued = await issueDeviceToken(env, {
    userId: input.userId,
    email: metaEnsured.meta.email ?? input.email,
    ...(input.deviceLabel ? { deviceLabel: input.deviceLabel } : {}),
    ...(input.platform ? { platform: input.platform } : {}),
    ...(input.extensionId ? { extensionId: input.extensionId } : {}),
    ...(input.browserVersion ? { browserVersion: input.browserVersion } : {}),
    ...(input.installId ? { installId: input.installId } : {})
  })
  if (!issued.ok) {
    if (issued.error === 'device_limit_reached') {
      return { ok: false, status: 403, error: 'device_limit_reached' }
    }
    return { ok: false, status: 503, error: issued.error }
  }

  let uninstallRevokeToken: string | null = null
  const candidate = createExtensionUninstallRevokeToken()
  const tokenPut = await putExtensionUninstallRevokeToken(env, candidate, {
    userId: issued.userId,
    deviceId: issued.deviceId,
    extensionId: input.extensionId?.trim() || null,
    createdAt: new Date().toISOString()
  })
  if (tokenPut.ok) {
    uninstallRevokeToken = candidate
  } else {
    warn('[DeviceRegister] 卸载 revoke token 写入失败，继续返回 device', {
      userId: issued.userId,
      deviceId: issued.deviceId,
      error: tokenPut.error
    })
  }

  return {
    ok: true,
    data: {
      deviceToken: issued.deviceToken,
      deviceId: issued.deviceId,
      userId: issued.userId,
      email: issued.email,
      displayName: null,
      avatarUrl: null,
      uninstallRevokeToken
    }
  }
}

export type VerifyAccessTokenFn = typeof verifySupabaseAccessToken

/**
 * 从 Authorization 取出并校验 Supabase access（注册端点内联鉴权）。
 */
async function requireSupabaseUser(
  env: Env,
  request: Request,
  verifyFn: VerifyAccessTokenFn = verifySupabaseAccessToken
): Promise<
  | { ok: true; userId: string; email: string | null; supabaseAuthAnonymous: boolean }
  | { ok: false; status: 401 | 500 | 503; error: string }
> {
  const authHeader = request.headers.get('authorization')
  if (!authHeader?.startsWith('Bearer ')) {
    return { ok: false, status: 401, error: 'missing_authorization' }
  }
  const accessToken = authHeader.slice('Bearer '.length).trim()
  if (!accessToken) {
    return { ok: false, status: 401, error: 'missing_authorization' }
  }

  if (!env.SUPABASE_URL?.trim()) {
    return { ok: false, status: 503, error: 'auth_unreachable' }
  }
  const verified = await verifyFn(env.SUPABASE_URL, accessToken, {
    anonKey: env.SUPABASE_ANON_KEY
  })
  if (!verified.ok) {
    if (verified.reason === 'auth_unreachable') {
      return { ok: false, status: 503, error: 'auth_unreachable' }
    }
    return { ok: false, status: 401, error: verified.reason }
  }

  return {
    ok: true,
    userId: verified.user.id,
    email: verified.user.email,
    supabaseAuthAnonymous: verified.user.supabaseAuthAnonymous
  }
}

export type HandleDeviceRegisterOptions = {
  verifyAccessToken?: VerifyAccessTokenFn
}

/**
 * 解析 body + website_connect 鉴权后签发 device。
 * `body` 由路由预解析传入（避免 request.json 二次消费）。
 */
export async function handleDeviceRegister(
  env: Env,
  request: Request,
  body: Record<string, unknown>,
  options?: HandleDeviceRegisterOptions
): Promise<DeviceRegisterResult> {
  const mode = typeof body.mode === 'string' ? body.mode.trim() : ''
  if (mode === 'session_exchange') {
    return { ok: false, status: 400, error: 'invalid_mode' }
  }
  if (mode !== 'website_connect') {
    return { ok: false, status: 400, error: 'invalid_mode' }
  }

  const extensionId =
    typeof body.extensionId === 'string' && body.extensionId.trim() ? body.extensionId.trim() : null
  const deviceLabel =
    typeof body.deviceLabel === 'string' && body.deviceLabel.trim() ? body.deviceLabel.trim() : null
  const platform =
    typeof body.platform === 'string' && body.platform.trim() ? body.platform.trim() : null
  const browserVersionRaw =
    typeof body.browserVersion === 'string' ? body.browserVersion.trim() : ''
  const browserVersion =
    browserVersionRaw.length >= 1 && browserVersionRaw.length <= BROWSER_VERSION_MAX_LEN
      ? browserVersionRaw
      : null
  const installIdRaw = typeof body.installId === 'string' ? body.installId.trim() : ''
  const installId = installIdRaw.length >= 1 && installIdRaw.length <= 64 ? installIdRaw : null

  const auth = await requireSupabaseUser(
    env,
    request,
    options?.verifyAccessToken ?? verifySupabaseAccessToken
  )
  if (!auth.ok) {
    return { ok: false, status: auth.status, error: auth.error }
  }

  // 拒 GoTrue 匿名用户换 device（外部 claim：is_anonymous）
  if (auth.supabaseAuthAnonymous) {
    return { ok: false, status: 403, error: 'anonymous_signup_disabled' }
  }

  info('[DeviceRegister] 已鉴权用户发 device token', {
    mode,
    userId: auth.userId,
    hasExtensionId: Boolean(extensionId),
    hasInstallId: Boolean(installId),
    hasBrowserVersion: Boolean(browserVersion)
  })

  return issueForAuthenticatedUser(env, {
    userId: auth.userId,
    email: auth.email,
    extensionId,
    deviceLabel,
    platform,
    browserVersion,
    installId
  })
}
