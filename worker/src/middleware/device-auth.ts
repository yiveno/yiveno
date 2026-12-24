/**
 * 设备 token 鉴权中间件（D 方案）。
 * Bearer → KV `devtok:`；短 TTL 内存缓存；lastSeenAt 节流写。
 * 残留匿名：遗留字段 `isAnonymousAtIssue === true` → 403 anonymous_not_allowed。
 */

import type { MiddlewareHandler } from 'hono'
import type { Env } from '../types/env'
import {
  deviceTokenLogSuffix,
  getDeviceTokenRecord,
  getUserMeta,
  putDeviceTokenRecord,
  putUserDevicesIndex,
  getUserDevicesIndex,
  isDeviceTokenFormat,
  isDeviceTokenKvUnavailableError,
  type DeviceTokenRecord
} from '../services/auth/device-token-kv'
import { TRIAL_TOKEN_PREFIX } from '../services/auth/trial-token-kv'
import { info, warn } from '../utils/logger'
import {
  AUTH_KV_TIMEOUT_MS,
  isTimeoutAbortError,
  raceWithTimeout
} from '../utils/race-with-timeout'
import { WORKER_ERROR_CODES } from '@yiveno/types'

/** 实例内缓存 TTL（毫秒）；跨 isolate 撤销最多延迟至此窗口 */
export const DEVICE_AUTH_CACHE_TTL_MS = 45_000

/** lastSeenAt 最短写入间隔 */
export const DEVICE_LAST_SEEN_THROTTLE_MS = 5 * 60_000

type DeviceAuthCacheEntry = {
  userId: string
  deviceId: string
  email: string | null
  /** 完整 token 仅存于 Map key；勿打日志 */
  expiresAt: number
  /** 上次成功写 lastSeenAt 的墙钟 */
  lastSeenWrittenAt: number
  /** 异步 touch 在途，防跨节流边界并发重复 KV 读/写 */
  touchInFlight: boolean
}

/** 可注入的缓存（测试用）；生产用模块级 Map */
export type DeviceAuthCacheStore = Map<string, DeviceAuthCacheEntry>

const defaultCache: DeviceAuthCacheStore = new Map()

let activeCache: DeviceAuthCacheStore = defaultCache

/** 测试：替换 / 清空缓存 */
export function setDeviceAuthCacheForTests(cache: DeviceAuthCacheStore | null): void {
  activeCache = cache ?? defaultCache
}

export function clearDeviceAuthCache(): void {
  activeCache.clear()
}

export function invalidateDeviceAuthCacheEntry(token: string): void {
  activeCache.delete(token)
}

/** 遗留匿名签发标记（旧 KV）；新签发不再写入该字段。 */
export function deviceTokenRecordIsLegacyAnonymous(record: DeviceTokenRecord): boolean {
  return record.isAnonymousAtIssue === true
}

interface DeviceAuthEnv {
  Bindings: Env
  Variables: {
    deviceUserId: string
    deviceId: string
    /** 与 supabase 路径对齐：双栈路由可读同一键 */
    supabaseUserId: string
    supabaseAccessToken: string
    supabaseUserEmail: string | null
  }
}

async function maybeTouchLastSeen(
  env: Env,
  token: string,
  record: DeviceTokenRecord,
  cacheEntry: DeviceAuthCacheEntry,
  now: number
): Promise<void> {
  if (now - cacheEntry.lastSeenWrittenAt < DEVICE_LAST_SEEN_THROTTLE_MS) {
    return
  }
  const lastSeenAt = new Date(now).toISOString()
  const updated: DeviceTokenRecord = { ...record, lastSeenAt }
  const put = await putDeviceTokenRecord(env, token, updated)
  if (!put.ok) return

  cacheEntry.lastSeenWrittenAt = now
  const index = await getUserDevicesIndex(env, record.userId)
  const devices = index.devices.map(d =>
    d.deviceId === record.deviceId ? { ...d, lastSeenAt } : d
  )
  await putUserDevicesIndex(env, record.userId, { devices })
}

/**
 * 解析 Bearer device token；命中后设置 device* / supabase* 变量。
 */
export function deviceAuth(): MiddlewareHandler<DeviceAuthEnv> {
  return async (c, next) => {
    const authHeader = c.req.header('authorization')
    if (!authHeader?.startsWith('Bearer ')) {
      return c.json({ error: 'missing_authorization' }, 401)
    }
    const token = authHeader.slice('Bearer '.length).trim()
    // 试用令牌不得走 device 门；诚实 403（非 401 malformed）
    if (token.startsWith(TRIAL_TOKEN_PREFIX)) {
      return c.json({ error: WORKER_ERROR_CODES.TRIAL_TOKEN_NOT_ALLOWED }, 403)
    }
    if (!token || !isDeviceTokenFormat(token)) {
      return c.json({ error: WORKER_ERROR_CODES.INVALID_TOKEN, reason: 'malformed' }, 401)
    }

    if (!c.env.AI_USAGE_KV) {
      return c.json({ error: 'kv_not_configured' }, 503)
    }

    const now = Date.now()
    const cached = activeCache.get(token)
    if (cached && cached.expiresAt > now) {
      c.set('deviceUserId', cached.userId)
      c.set('deviceId', cached.deviceId)
      c.set('supabaseUserId', cached.userId)
      c.set('supabaseAccessToken', '')
      c.set('supabaseUserEmail', cached.email)
      // lastSeen 节流窗内跳过 KV；跨边界时 touchInFlight 防并发重复
      if (now - cached.lastSeenWrittenAt >= DEVICE_LAST_SEEN_THROTTLE_MS && !cached.touchInFlight) {
        cached.touchInFlight = true
        const touchTask = getDeviceTokenRecord(c.env, token)
          .then(async record => {
            if (record && !record.revokedAt) {
              if (deviceTokenRecordIsLegacyAnonymous(record)) {
                activeCache.delete(token)
                return
              }
              await maybeTouchLastSeen(c.env, token, record, cached, now)
            } else if (record?.revokedAt) {
              activeCache.delete(token)
            }
          })
          .catch(() => {
            // KV 瞬断：跳过 touch，不扰动鉴权成功路径
          })
          .finally(() => {
            cached.touchInFlight = false
          })
        try {
          c.executionCtx.waitUntil(touchTask)
        } catch {
          void touchTask
        }
      }
      return await next()
    }

    let record: DeviceTokenRecord | null
    try {
      record = await raceWithTimeout(getDeviceTokenRecord(c.env, token), AUTH_KV_TIMEOUT_MS)
    } catch (err) {
      if (isDeviceTokenKvUnavailableError(err) || isTimeoutAbortError(err)) {
        warn('[DeviceAuth] KV 读失败/超时，鉴权暂不可用', {
          tokenSuffix: deviceTokenLogSuffix(token),
          ...(isTimeoutAbortError(err) ? { timedOut: true } : {})
        })
        return c.json({ error: WORKER_ERROR_CODES.AUTH_UNAVAILABLE }, 503)
      }
      throw err
    }
    if (!record) {
      activeCache.delete(token)
      warn('[DeviceAuth] token 不存在', {
        tokenSuffix: deviceTokenLogSuffix(token)
      })
      return c.json({ error: WORKER_ERROR_CODES.INVALID_TOKEN, reason: 'unknown' }, 401)
    }
    if (record.revokedAt) {
      activeCache.delete(token)
      warn('[DeviceAuth] token 已撤销', {
        tokenSuffix: deviceTokenLogSuffix(token)
      })
      return c.json({ error: WORKER_ERROR_CODES.INVALID_TOKEN, reason: 'revoked' }, 401)
    }

    // 残留匿名 device（遗留 isAnonymousAtIssue）一律 403；扩展启动 probe 会清本机会话
    if (deviceTokenRecordIsLegacyAnonymous(record)) {
      warn('[DeviceAuth] 拒绝遗留匿名 device token', {
        deviceId: record.deviceId,
        userId: record.userId,
        tokenSuffix: deviceTokenLogSuffix(token)
      })
      return c.json({ error: WORKER_ERROR_CODES.ANONYMOUS_NOT_ALLOWED }, 403)
    }

    let meta: Awaited<ReturnType<typeof getUserMeta>>
    try {
      meta = await raceWithTimeout(getUserMeta(c.env, record.userId), AUTH_KV_TIMEOUT_MS)
    } catch (err) {
      if (isTimeoutAbortError(err)) {
        warn('[DeviceAuth] 读 user_meta 超时，鉴权暂不可用', {
          userId: record.userId,
          tokenSuffix: deviceTokenLogSuffix(token)
        })
        return c.json({ error: WORKER_ERROR_CODES.AUTH_UNAVAILABLE }, 503)
      }
      throw err
    }
    const email = meta?.email ?? null

    const entry: DeviceAuthCacheEntry = {
      userId: record.userId,
      deviceId: record.deviceId,
      email,
      expiresAt: now + DEVICE_AUTH_CACHE_TTL_MS,
      lastSeenWrittenAt: 0,
      touchInFlight: false
    }
    const lastSeenMs = Date.parse(record.lastSeenAt)
    if (Number.isFinite(lastSeenMs)) {
      entry.lastSeenWrittenAt = lastSeenMs
    }
    activeCache.set(token, entry)

    await maybeTouchLastSeen(c.env, token, record, entry, now)

    info('[DeviceAuth] 鉴权通过', {
      deviceId: record.deviceId,
      userId: record.userId,
      tokenSuffix: deviceTokenLogSuffix(token)
    })

    c.set('deviceUserId', record.userId)
    c.set('deviceId', record.deviceId)
    c.set('supabaseUserId', record.userId)
    c.set('supabaseAccessToken', '')
    c.set('supabaseUserEmail', email)
    return await next()
  }
}
