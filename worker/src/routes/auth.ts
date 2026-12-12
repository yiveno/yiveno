/**
 * 认证路由
 *
 * - D 方案：`POST /device-register` 发设备 token；设备列表 / 撤销 / 改名；`POST /device-revoke-self`
 * - 旧 `POST /extension-session` → 410（设计 §2.1 推荐 ②）
 * - 旧 `POST /website-session`（扩展→官网反铸）已删除；接通只剩官网→扩展
 * - uninstall-revoke：一次性票撤 device token（payload={userId,deviceId}）
 * - 遗留自建 OAuth（/providers /start /callback）已退役
 */

import { Hono } from 'hono'
import type { Env } from '../types/env'
import { deviceAuth, invalidateDeviceAuthCacheEntry } from '../middleware/device-auth'
import { rejectIfAnonymous } from '../middleware/reject-if-anonymous'
import { consumeExtensionUninstallRevoke } from '../services/auth/consume-extension-uninstall-revoke'
import { handleDeviceRegister } from '../services/auth/device-register'
import {
  DEVICE_LABEL_MAX_LEN,
  listDevicesForUser,
  renameDeviceById,
  revokeDeviceById,
  revokeDeviceTokenSelf
} from '../services/auth/device-token-kv'
import { getPreferredNameForUser, setPreferredNameForUser } from '../data-access/preferred-name'
import { issueTrialToken } from '../services/auth/issue-trial-token'
import { error as logErrorMessage, info } from '../utils/logger'

type AuthVars = {
  Bindings: Env
  Variables: {
    supabaseUserId: string
    supabaseAccessToken: string
    supabaseUserEmail: string | null
    deviceId?: string
  }
}

export const authRouter = new Hono<AuthVars>()

/**
 * POST /api/auth/device-register
 *
 * 扩展拿 device token：官网 website_connect（批 D：session_exchange 已删）。
 * 鉴权按 mode 内联；不写 ext_auth_session、不挤掉其它设备。
 */
authRouter.post('/device-register', async c => {
  let body: Record<string, unknown> = {}
  try {
    const parsed = await c.req.json().catch(() => null)
    if (typeof parsed === 'object' && parsed !== null) {
      body = parsed as Record<string, unknown>
    }
  } catch {
    body = {}
  }

  try {
    const result = await handleDeviceRegister(c.env, c.req.raw, body)
    if (!result.ok) {
      return c.json({ error: result.error }, result.status)
    }
    info('[Auth] device-register 已返回', {
      userId: result.data.userId,
      deviceId: result.data.deviceId
    })
    return c.json({ success: true, data: result.data })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    logErrorMessage('[Auth] device-register 异常', { detail: msg })
    return c.json({ error: 'device_register_failed' }, 500)
  }
})

/**
 * POST /api/auth/trial-token
 *
 * 安装级试用令牌签发（无账号）：`{ installId, turnstileToken }`。
 * 同 installId 幂等重取；首次须 Turnstile；限频防刷。
 */
authRouter.post('/trial-token', async c => {
  let installId: string | undefined
  let turnstileToken: string | undefined
  try {
    const body = (await c.req.json().catch(() => null)) as {
      installId?: unknown
      turnstileToken?: unknown
    } | null
    if (typeof body?.installId === 'string') installId = body.installId
    if (typeof body?.turnstileToken === 'string') turnstileToken = body.turnstileToken
  } catch {
    installId = undefined
    turnstileToken = undefined
  }

  const ipHeader = c.req.header('CF-Connecting-IP')
  const ip = ipHeader?.trim() || null

  try {
    const result = await issueTrialToken(c.env, { installId, turnstileToken, ip })
    if (!result.ok) {
      return c.json({ error: result.error }, result.status)
    }
    info('[Auth] trial-token 已返回', {
      installId: result.installId,
      reused: result.reused,
      hostedUsed: result.hostedUsed,
      embedUsed: result.embedUsed
    })
    return c.json({
      success: true,
      data: {
        trialToken: result.trialToken,
        installId: result.installId,
        createdAt: result.createdAt,
        reused: result.reused,
        hostedLimit: result.hostedLimit,
        embedLimit: result.embedLimit,
        hostedUsed: result.hostedUsed,
        embedUsed: result.embedUsed
      }
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    logErrorMessage('[Auth] trial-token 异常', { detail: msg })
    return c.json({ error: 'trial_token_issue_failed' }, 500)
  }
})

/**
 * POST /api/auth/device-revoke-self
 *
 * 扩展 Settings 退出：撤**本** device token。
 */
authRouter.post('/device-revoke-self', deviceAuth(), async c => {
  const authHeader = c.req.header('authorization') ?? ''
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : ''
  const userId = c.get('supabaseUserId')
  try {
    const result = await revokeDeviceTokenSelf(c.env, token)
    if (!result.ok) {
      return c.json({ error: result.error }, 503)
    }
    if (token) {
      invalidateDeviceAuthCacheEntry(token)
    }
    info('[Auth] device-revoke-self', {
      userId,
      revoked: result.revoked,
      deviceId: result.deviceId ?? null
    })
    return c.json({ success: true, data: { revoked: result.revoked } })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    logErrorMessage('[Auth] device-revoke-self 异常', { userId, detail: msg })
    return c.json({ error: 'device_revoke_failed' }, 500)
  }
})

/**
 * GET /api/auth/devices
 *
 * 设备列表（扩展 Settings）。仅 device Bearer；匿名 device → 403。
 * 索引漂移 id 不返回（逐个核对 `devtok:`）。
 */
authRouter.get('/devices', deviceAuth(), async c => {
  const anon = rejectIfAnonymous(c)
  if (anon) return anon
  const userId = c.get('supabaseUserId')
  try {
    const result = await listDevicesForUser(c.env, userId)
    if (!result.ok) {
      return c.json({ error: result.error }, 503)
    }
    return c.json({ success: true, data: { devices: result.devices } })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    logErrorMessage('[Auth] devices 列表异常', { userId, detail: msg })
    return c.json({ error: 'devices_list_failed' }, 500)
  }
})

/**
 * POST /api/auth/device-revoke
 *
 * 撤销指定设备（body `{ deviceId }`）。仅 device Bearer；匿名拒绝。
 * 仅限本用户；含撤销自身（等同该设备退出）。不存在 / 非本人 → 404。
 */
authRouter.post('/device-revoke', deviceAuth(), async c => {
  const anon = rejectIfAnonymous(c)
  if (anon) return anon
  const userId = c.get('supabaseUserId')
  let deviceId = ''
  try {
    const body = await c.req.json().catch(() => null)
    if (typeof body === 'object' && body !== null) {
      const raw = (body as { deviceId?: unknown }).deviceId
      if (typeof raw === 'string') deviceId = raw
    }
  } catch {
    deviceId = ''
  }
  if (!deviceId.trim()) {
    return c.json({ error: 'missing_device_id' }, 400)
  }
  try {
    const result = await revokeDeviceById(c.env, userId, deviceId)
    if (!result.ok) {
      return c.json({ error: result.error }, 503)
    }
    if (!result.revoked) {
      return c.json({ error: 'not_found' }, 404)
    }
    invalidateDeviceAuthCacheEntry(result.deviceToken)
    info('[Auth] device-revoke', { userId, deviceId: deviceId.trim() })
    return c.json({ success: true, data: { revoked: true } })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    logErrorMessage('[Auth] device-revoke 异常', { userId, detail: msg })
    return c.json({ error: 'device_revoke_failed' }, 500)
  }
})

/**
 * POST /api/auth/device-rename
 *
 * 改设备名（body `{ deviceId, name }`）；仅 device Bearer；匿名拒绝；trim 后空或超 64 → 400。
 */
authRouter.post('/device-rename', deviceAuth(), async c => {
  const anon = rejectIfAnonymous(c)
  if (anon) return anon
  const userId = c.get('supabaseUserId')
  let deviceId = ''
  let name = ''
  try {
    const body = await c.req.json().catch(() => null)
    if (typeof body === 'object' && body !== null) {
      const rawId = (body as { deviceId?: unknown }).deviceId
      const rawName = (body as { name?: unknown }).name
      if (typeof rawId === 'string') deviceId = rawId
      if (typeof rawName === 'string') name = rawName
    }
  } catch {
    deviceId = ''
    name = ''
  }
  if (!deviceId.trim()) {
    return c.json({ error: 'missing_device_id' }, 400)
  }
  const trimmedName = name.trim()
  if (!trimmedName || trimmedName.length > DEVICE_LABEL_MAX_LEN) {
    return c.json({ error: 'invalid_name' }, 400)
  }
  try {
    const result = await renameDeviceById(c.env, userId, deviceId, trimmedName)
    if (!result.ok) {
      if (result.error === 'invalid_name') {
        return c.json({ error: 'invalid_name' }, 400)
      }
      return c.json({ error: result.error }, 503)
    }
    if ('notFound' in result && result.notFound) {
      return c.json({ error: 'not_found' }, 404)
    }
    if (!('device' in result)) {
      return c.json({ error: 'not_found' }, 404)
    }
    info('[Auth] device-rename', { userId, deviceId: deviceId.trim() })
    return c.json({ success: true, data: { device: result.device } })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    logErrorMessage('[Auth] device-rename 异常', { userId, detail: msg })
    return c.json({ error: 'device_rename_failed' }, 500)
  }
})

/**
 * GET /api/auth/profile
 *
 * 读账号资料（当前仅称呼 preferredName）。双栈 Bearer；匿名可用（同 userId 转正后保留）。
 */
authRouter.get('/profile', deviceAuth(), async c => {
  const userId = c.get('supabaseUserId')
  try {
    const result = await getPreferredNameForUser(c.env, userId)
    if (!result.ok) {
      const status = result.error === 'supabase_unavailable' ? 503 : 500
      return c.json({ error: result.error }, status)
    }
    return c.json({ success: true, data: { preferredName: result.preferredName } })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    logErrorMessage('[Auth] profile 读取异常', { userId, detail: msg })
    return c.json({ error: 'profile_read_failed' }, 500)
  }
})

/**
 * PATCH /api/auth/profile
 *
 * 更新称呼（body `{ preferredName }`）。双栈 Bearer；匿名可用；纯空白=清空。
 */
authRouter.patch('/profile', deviceAuth(), async c => {
  const userId = c.get('supabaseUserId')
  let preferredNameRaw: unknown = ''
  try {
    const body = await c.req.json().catch(() => null)
    if (typeof body === 'object' && body !== null && 'preferredName' in body) {
      preferredNameRaw = (body as { preferredName: unknown }).preferredName
    }
  } catch {
    preferredNameRaw = ''
  }
  try {
    const result = await setPreferredNameForUser(c.env, userId, preferredNameRaw)
    if (!result.ok) {
      const status = result.error === 'supabase_unavailable' ? 503 : 500
      return c.json({ error: result.error }, status)
    }
    info('[Auth] profile preferredName 已更新', {
      userId,
      empty: result.preferredName.length === 0,
      length: result.preferredName.length
    })
    return c.json({ success: true, data: { preferredName: result.preferredName } })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    logErrorMessage('[Auth] profile 写入异常', { userId, detail: msg })
    return c.json({ error: 'profile_write_failed' }, 500)
  }
})

/**
 * POST /api/auth/extension-session
 *
 * 已弃用（D 方案改走 `/device-register`）。返回 410 Gone。
 * 注意：过渡期旧扩展 Connect 会断；不得擅自改回旧 mint 行为（见汇报）。
 */
authRouter.post('/extension-session', async c => {
  return c.json(
    {
      error: 'gone',
      message: 'Use POST /api/auth/device-register'
    },
    410
  )
})

/**
 * POST /api/auth/extension-uninstall-revoke
 *
 * 公开：body `{ token }`。消费一次性卸载票 → 撤对应 device token。
 * **不**动官网浏览器会话。
 */
authRouter.post('/extension-uninstall-revoke', async c => {
  let token = ''
  try {
    const body = await c.req.json().catch(() => null)
    if (typeof body === 'object' && body !== null) {
      const raw = (body as { token?: unknown }).token
      if (typeof raw === 'string') {
        token = raw
      }
    }
  } catch {
    token = ''
  }

  try {
    const result = await consumeExtensionUninstallRevoke(c.env, token)
    if (!result.ok) {
      const status = result.error === 'empty_token' ? 400 : 404
      return c.json({ error: result.error }, status)
    }
    if (result.deviceToken) {
      invalidateDeviceAuthCacheEntry(result.deviceToken)
    }
    return c.json({
      success: true,
      data: {
        revoked: result.revoked
      }
    })
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err)
    logErrorMessage('[Auth] extension-uninstall-revoke 异常', { detail: msg })
    return c.json({ error: 'uninstall_revoke_failed' }, 500)
  }
})
