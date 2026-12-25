/**
 * 设备 token（D 方案）KV 读写：devtok / user_devs / user_meta。
 * 日志只打 deviceId / token 末 4 字符；禁止完整 token 进日志。
 */

import type { Env } from '../../types/env'
import { warn } from '../../utils/logger'

/** Bearer / 存储用前缀（与 JWT / uninstall revoke 区分） */
export const DEVICE_TOKEN_PREFIX = 'ydt_' as const

/** 每账号设备软上限（设计 §10）；超出拒绝新注册 */
export const DEVICE_CAP_PER_USER = 20 as const

/** 设备展示名长度上限（trim 后） */
export const DEVICE_LABEL_MAX_LEN = 64 as const

/** 浏览器版本整串字段长度上限（trim 后；如 Chrome 131） */
export const BROWSER_VERSION_MAX_LEN = 32 as const

/** 列表自愈：lastSeen 超过此毫秒数的设备行自动撤销（180 天） */
export const DEVICE_STALE_REVOKE_MS = 180 * 24 * 60 * 60 * 1000

const DEVTOK_PREFIX = 'devtok:' as const
const USER_DEVS_PREFIX = 'user_devs:' as const
const USER_META_PREFIX = 'user_meta:' as const

/** 设备记录（权威：devtok:{token}） */
export type DeviceTokenRecord = {
  deviceId: string
  userId: string
  createdAt: string
  lastSeenAt: string
  deviceLabel: string
  platform: string
  extensionId?: string
  /** 浏览器主版本（如 131）；可选 */
  browserVersion?: string
  /** 扩展安装 id（同安装重复 Connect 替换而非新增） */
  installId?: string
  /**
   * 遗留：旧匿名签发标记。新签发不再写入。
   * 鉴权：=== true → 403；缺省/false → 正式。
   */
  isAnonymousAtIssue?: boolean
  revokedAt?: string
}

/** 用户设备索引行（含完整 token，仅服务端；API 响应不得外泄） */
type UserDeviceIndexEntry = {
  deviceId: string
  deviceLabel: string
  platform: string
  createdAt: string
  lastSeenAt: string
  /** token 末 8 字符，仅运维对照，非密钥 */
  tokenKeySuffix: string
  /** 完整 device token；用于按 deviceId 撤销 / 核对 devtok 存在性 */
  deviceToken?: string
}

/** 对官网/扩展暴露的设备列表行（无 token / installId） */
export type DeviceListItem = {
  deviceId: string
  name: string
  platform: string
  lastSeenAt: string
  createdAt: string
  /** 注册时的扩展 id；旧记录可空 */
  extensionId: string | null
  /** 浏览器版本整串（如 Chrome 131）；旧记录可空 */
  browserVersion: string | null
}

/** trim 后 1..上限才返回；超长按未传（null），不截断。 */
export function normalizeBrowserVersion(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim() ?? ''
  if (trimmed.length < 1 || trimmed.length > BROWSER_VERSION_MAX_LEN) return null
  return trimmed
}

/** 列表行：从 DeviceTokenRecord 投影（永不带 installId / token）。 */
function toDeviceListItem(record: DeviceTokenRecord): DeviceListItem {
  return {
    deviceId: record.deviceId,
    name: record.deviceLabel,
    platform: record.platform,
    lastSeenAt: record.lastSeenAt,
    createdAt: record.createdAt,
    extensionId: record.extensionId?.trim() || null,
    browserVersion: record.browserVersion?.trim() || null
  }
}

export type UserDevicesIndex = {
  devices: UserDeviceIndexEntry[]
}

/** 用户邮箱等元数据（不再存匿名标记）。旧 KV 未知键读取时忽略。 */
export type UserMetaRecord = {
  email?: string
  updatedAt: string
  /** 账号注销进行中：撤全设备后写入，deleteUser 成功后删 meta。 */
  accountDeletionStartedAt?: string
}

/**
 * 标记账号注销中（幂等）；撤全设备后、清云数据前调用。
 */
export async function markAccountDeletionStarted(env: Env, userId: string): Promise<void> {
  const existing = await getUserMeta(env, userId)
  if (existing?.accountDeletionStartedAt) {
    return
  }
  const now = new Date().toISOString()
  const put = await putUserMeta(env, userId, {
    ...(existing?.email ? { email: existing.email } : {}),
    updatedAt: now,
    accountDeletionStartedAt: now
  })
  if (!put.ok) {
    throw new Error('account_delete_failed')
  }
}

/** 生成 opaque device token：`ydt_` + 64 hex（两次 UUID 去连字符）。 */
export function createDeviceToken(): string {
  const hex = `${crypto.randomUUID().replace(/-/g, '')}${crypto.randomUUID().replace(/-/g, '')}`
  return `${DEVICE_TOKEN_PREFIX}${hex}`
}

export function isDeviceTokenFormat(token: string): boolean {
  return /^ydt_[0-9a-f]{64}$/i.test(token)
}

export function deviceTokenKvKey(token: string): string {
  return `${DEVTOK_PREFIX}${token}`
}

export function userDevicesKvKey(userId: string): string {
  return `${USER_DEVS_PREFIX}${userId}`
}

export function userMetaKvKey(userId: string): string {
  return `${USER_META_PREFIX}${userId}`
}

/** 日志用：只暴露末 4 字符 */
export function deviceTokenLogSuffix(token: string): string {
  return token.slice(-4)
}

/** KV 读失败（与「无此 token」区分；勿再折成 null）。 */
export class DeviceTokenKvUnavailableError extends Error {
  readonly code = 'auth_unavailable' as const
  constructor() {
    super('auth_unavailable')
    this.name = 'DeviceTokenKvUnavailableError'
  }
}

export function isDeviceTokenKvUnavailableError(
  error: unknown
): error is DeviceTokenKvUnavailableError {
  return error instanceof DeviceTokenKvUnavailableError
}

export async function getDeviceTokenRecord(
  env: Env,
  token: string
): Promise<DeviceTokenRecord | null> {
  const kv = env.AI_USAGE_KV
  if (!kv) return null
  try {
    const raw = await kv.get(deviceTokenKvKey(token))
    if (!raw) return null
    const parsed = JSON.parse(raw) as unknown
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      typeof (parsed as DeviceTokenRecord).deviceId !== 'string' ||
      typeof (parsed as DeviceTokenRecord).userId !== 'string'
    ) {
      return null
    }
    return parsed as DeviceTokenRecord
  } catch (err) {
    // JSON 解析失败仍视为无有效记录；仅 KV 传输/绑定故障上抛
    if (err instanceof SyntaxError) {
      warn('[DeviceAuth] 读取 devtok 解析失败')
      return null
    }
    warn('[DeviceAuth] 读取 devtok 失败（KV 不可用）')
    throw new DeviceTokenKvUnavailableError()
  }
}

export async function putDeviceTokenRecord(
  env: Env,
  token: string,
  record: DeviceTokenRecord
): Promise<{ ok: true } | { ok: false; error: 'kv_unavailable' | 'kv_put_failed' }> {
  const kv = env.AI_USAGE_KV
  if (!kv) return { ok: false, error: 'kv_unavailable' }
  try {
    await kv.put(deviceTokenKvKey(token), JSON.stringify(record))
    return { ok: true }
  } catch {
    warn('[DeviceAuth] 写入 devtok 失败', {
      deviceId: record.deviceId,
      tokenSuffix: deviceTokenLogSuffix(token)
    })
    return { ok: false, error: 'kv_put_failed' }
  }
}

export async function deleteDeviceTokenRecord(env: Env, token: string): Promise<void> {
  if (!env.AI_USAGE_KV) return
  try {
    await env.AI_USAGE_KV.delete(deviceTokenKvKey(token))
  } catch {
    warn('[DeviceAuth] 删除 devtok 失败', { tokenSuffix: deviceTokenLogSuffix(token) })
  }
}

export async function getUserDevicesIndex(env: Env, userId: string): Promise<UserDevicesIndex> {
  const kv = env.AI_USAGE_KV
  if (!kv) return { devices: [] }
  try {
    const raw = await kv.get(userDevicesKvKey(userId))
    if (!raw) return { devices: [] }
    const parsed = JSON.parse(raw) as unknown
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      !Array.isArray((parsed as UserDevicesIndex).devices)
    ) {
      return { devices: [] }
    }
    return parsed as UserDevicesIndex
  } catch {
    warn('[DeviceAuth] 读取 user_devs 失败', { userId })
    return { devices: [] }
  }
}

export async function putUserDevicesIndex(
  env: Env,
  userId: string,
  index: UserDevicesIndex
): Promise<{ ok: true } | { ok: false; error: 'kv_unavailable' | 'kv_put_failed' }> {
  const kv = env.AI_USAGE_KV
  if (!kv) return { ok: false, error: 'kv_unavailable' }
  try {
    await kv.put(userDevicesKvKey(userId), JSON.stringify(index))
    return { ok: true }
  } catch {
    warn('[DeviceAuth] 写入 user_devs 失败', { userId })
    return { ok: false, error: 'kv_put_failed' }
  }
}

export async function getUserMeta(env: Env, userId: string): Promise<UserMetaRecord | null> {
  const kv = env.AI_USAGE_KV
  if (!kv) return null
  try {
    const raw = await kv.get(userMetaKvKey(userId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as unknown
    if (typeof parsed !== 'object' || parsed === null) {
      return null
    }
    const obj = parsed as Record<string, unknown>
    const updatedAt = obj.updatedAt
    if (typeof updatedAt !== 'string' || !updatedAt) {
      return null
    }
    const email = typeof obj.email === 'string' ? obj.email : undefined
    return {
      updatedAt,
      ...(email ? { email } : {})
    }
  } catch {
    warn('[DeviceAuth] 读取 user_meta 失败', { userId })
    return null
  }
}

export async function putUserMeta(
  env: Env,
  userId: string,
  meta: UserMetaRecord
): Promise<{ ok: true } | { ok: false; error: 'kv_unavailable' | 'kv_put_failed' }> {
  const kv = env.AI_USAGE_KV
  if (!kv) return { ok: false, error: 'kv_unavailable' }
  try {
    await kv.put(userMetaKvKey(userId), JSON.stringify(meta))
    return { ok: true }
  } catch {
    warn('[DeviceAuth] 写入 user_meta 失败', { userId })
    return { ok: false, error: 'kv_put_failed' }
  }
}

/** 删除 user_meta（匿名清理 / 账号注销后幂等）。 */
export async function deleteUserMeta(env: Env, userId: string): Promise<void> {
  if (!env.AI_USAGE_KV) return
  try {
    await env.AI_USAGE_KV.delete(userMetaKvKey(userId))
  } catch {
    warn('[DeviceAuth] 删除 user_meta 失败', { userId })
  }
}

/**
 * 撤销该用户全部 device token：删各 `devtok:` 后清空 `user_devs`。
 * 无设备 / 无 KV → 跳过（幂等）。
 */
export async function revokeAllDevicesForUser(env: Env, userId: string): Promise<void> {
  if (!env.AI_USAGE_KV) return
  const index = await getUserDevicesIndex(env, userId)
  for (const entry of index.devices) {
    const token = entry.deviceToken?.trim()
    if (!token) continue
    await deleteDeviceTokenRecord(env, token)
  }
  try {
    await env.AI_USAGE_KV.delete(userDevicesKvKey(userId))
  } catch {
    warn('[DeviceAuth] 删除 user_devs 失败', { userId })
  }
}

/** ISO 时间戳解析为 ms；不可解析返回 null（坏数据不参与过期判定）。 */
function parseTimestampMs(iso: string): number | null {
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : null
}

/**
 * 列出用户设备：从 user_devs 取 id 后逐个核对 `devtok:` 存在性；
 * 索引漂移（无对应 token）的行不返回，并尽力从索引剔除。
 * 再按固定顺序自愈：先过期撤销（lastSeen > 180 天），再同 installId 折叠。
 */
export async function listDevicesForUser(
  env: Env,
  userId: string
): Promise<{ ok: true; devices: DeviceListItem[] } | { ok: false; error: 'kv_unavailable' }> {
  if (!env.AI_USAGE_KV) return { ok: false, error: 'kv_unavailable' }
  const index = await getUserDevicesIndex(env, userId)
  const kept: UserDeviceIndexEntry[] = []
  const records: DeviceTokenRecord[] = []
  let drifted = false
  let staleRevoked = false
  let folded = false
  const healedDeviceIds: string[] = []

  // 1) 漂移清理：token 缺失 / 已撤销 / userId 不符
  for (const entry of index.devices) {
    const token = entry.deviceToken?.trim()
    if (!token) {
      drifted = true
      continue
    }
    let record: DeviceTokenRecord | null
    try {
      record = await getDeviceTokenRecord(env, token)
    } catch (err) {
      if (isDeviceTokenKvUnavailableError(err)) {
        return { ok: false, error: 'kv_unavailable' }
      }
      throw err
    }
    if (!record || record.revokedAt || record.userId !== userId) {
      drifted = true
      continue
    }
    kept.push({
      ...entry,
      deviceLabel: record.deviceLabel,
      platform: record.platform,
      lastSeenAt: record.lastSeenAt,
      createdAt: record.createdAt,
      deviceToken: token
    })
    records.push(record)
  }

  // 2) 过期撤销：lastSeen 可解析且早于 now - 180 天
  const now = Date.now()
  const afterStaleKept: UserDeviceIndexEntry[] = []
  const afterStaleRecords: DeviceTokenRecord[] = []
  for (let i = 0; i < kept.length; i++) {
    const entry = kept[i]!
    const record = records[i]!
    const lastSeenMs = parseTimestampMs(record.lastSeenAt)
    if (lastSeenMs !== null && lastSeenMs < now - DEVICE_STALE_REVOKE_MS) {
      staleRevoked = true
      healedDeviceIds.push(record.deviceId)
      const token = entry.deviceToken?.trim()
      if (token) await deleteDeviceTokenRecord(env, token)
      continue
    }
    afterStaleKept.push(entry)
    afterStaleRecords.push(record)
  }

  // 3) 同 installId 折叠：保留 lastSeen 最新（并列保留 createdAt 最新）；无 installId 不参与
  const survivors = new Set<number>()
  const byInstallId = new Map<string, number[]>()
  for (let i = 0; i < afterStaleRecords.length; i++) {
    const installId = afterStaleRecords[i]!.installId?.trim()
    if (!installId) {
      survivors.add(i)
      continue
    }
    const group = byInstallId.get(installId)
    if (group) group.push(i)
    else byInstallId.set(installId, [i])
  }

  for (const indices of byInstallId.values()) {
    let best = indices[0]!
    for (let j = 1; j < indices.length; j++) {
      const idx = indices[j]!
      const bestRec = afterStaleRecords[best]!
      const cand = afterStaleRecords[idx]!
      const bestSeen = parseTimestampMs(bestRec.lastSeenAt) ?? 0
      const candSeen = parseTimestampMs(cand.lastSeenAt) ?? 0
      if (candSeen > bestSeen) {
        best = idx
        continue
      }
      if (candSeen === bestSeen) {
        const bestCreated = parseTimestampMs(bestRec.createdAt) ?? 0
        const candCreated = parseTimestampMs(cand.createdAt) ?? 0
        if (candCreated > bestCreated) best = idx
      }
    }
    survivors.add(best)
    for (const idx of indices) {
      if (idx === best) continue
      folded = true
      healedDeviceIds.push(afterStaleRecords[idx]!.deviceId)
      const token = afterStaleKept[idx]!.deviceToken?.trim()
      if (token) await deleteDeviceTokenRecord(env, token)
    }
  }

  const finalKept: UserDeviceIndexEntry[] = []
  const devices: DeviceListItem[] = []
  for (let i = 0; i < afterStaleKept.length; i++) {
    if (!survivors.has(i)) continue
    finalKept.push(afterStaleKept[i]!)
    devices.push(toDeviceListItem(afterStaleRecords[i]!))
  }

  if (drifted || staleRevoked || folded) {
    if (healedDeviceIds.length > 0) {
      warn('[DeviceAuth] listDevices 自愈撤销', { userId, revokedDeviceIds: healedDeviceIds })
    }
    await putUserDevicesIndex(env, userId, { devices: finalKept })
  }

  return { ok: true, devices }
}

/**
 * 签发一条 device token：写 devtok + 追加 user_devs（不挤掉其它设备）。
 * 同 `installId` 已有存活设备 → 替换旧 token（不占新槽、不触发 cap）。
 * 已达 {@link DEVICE_CAP_PER_USER}（按存活设备计）→ `device_limit_reached`。
 */
export async function issueDeviceToken(
  env: Env,
  input: {
    userId: string
    email?: string | null
    deviceLabel?: string
    platform?: string
    extensionId?: string | null
    browserVersion?: string | null
    installId?: string | null
  }
): Promise<
  | {
      ok: true
      deviceToken: string
      deviceId: string
      userId: string
      email: string | null
    }
  | { ok: false; error: 'kv_unavailable' | 'kv_put_failed' | 'device_limit_reached' }
> {
  if (!env.AI_USAGE_KV) return { ok: false, error: 'kv_unavailable' }

  // 先列存活设备再判 cap（顺带清漂移索引）
  const listed = await listDevicesForUser(env, input.userId)
  if (!listed.ok) return listed

  const installId = input.installId?.trim() || null
  const now = new Date().toISOString()
  const deviceLabel = input.deviceLabel?.trim() || 'Unknown device'
  const platform = input.platform?.trim() || 'unknown'
  const email = input.email?.trim() || null
  const browserVersion = normalizeBrowserVersion(input.browserVersion)

  // 同安装幂等：找到已有 installId 则替换 token，不新增设备槽
  if (installId) {
    const index = await getUserDevicesIndex(env, input.userId)
    for (const entry of index.devices) {
      const existingToken = entry.deviceToken?.trim()
      if (!existingToken) continue
      let existingRecord: DeviceTokenRecord | null
      try {
        existingRecord = await getDeviceTokenRecord(env, existingToken)
      } catch (err) {
        if (isDeviceTokenKvUnavailableError(err)) {
          return { ok: false, error: 'kv_unavailable' }
        }
        throw err
      }
      if (
        !existingRecord ||
        existingRecord.revokedAt ||
        existingRecord.userId !== input.userId ||
        existingRecord.installId !== installId
      ) {
        continue
      }

      const deviceToken = createDeviceToken()
      const record: DeviceTokenRecord = {
        deviceId: existingRecord.deviceId,
        userId: input.userId,
        createdAt: existingRecord.createdAt,
        lastSeenAt: now,
        deviceLabel,
        platform,
        installId,
        ...(input.extensionId?.trim()
          ? { extensionId: input.extensionId.trim() }
          : existingRecord.extensionId
            ? { extensionId: existingRecord.extensionId }
            : {}),
        // 新值优先；无新值保留旧 browserVersion（与 extensionId 同口径）
        ...(browserVersion
          ? { browserVersion }
          : existingRecord.browserVersion
            ? { browserVersion: existingRecord.browserVersion }
            : {})
      }
      const putTok = await putDeviceTokenRecord(env, deviceToken, record)
      if (!putTok.ok) return putTok

      await deleteDeviceTokenRecord(env, existingToken)
      const nextIndex = await getUserDevicesIndex(env, input.userId)
      const entryIdx = nextIndex.devices.findIndex(d => d.deviceId === existingRecord.deviceId)
      if (entryIdx >= 0) {
        nextIndex.devices[entryIdx] = {
          ...nextIndex.devices[entryIdx]!,
          deviceLabel,
          platform,
          lastSeenAt: now,
          tokenKeySuffix: deviceToken.slice(-8),
          deviceToken
        }
      } else {
        nextIndex.devices.push({
          deviceId: existingRecord.deviceId,
          deviceLabel,
          platform,
          createdAt: existingRecord.createdAt,
          lastSeenAt: now,
          tokenKeySuffix: deviceToken.slice(-8),
          deviceToken
        })
      }
      const putIdx = await putUserDevicesIndex(env, input.userId, nextIndex)
      if (!putIdx.ok) {
        await deleteDeviceTokenRecord(env, deviceToken)
        return putIdx
      }

      const existingMeta = await getUserMeta(env, input.userId)
      const metaEmail = email ?? existingMeta?.email ?? null
      const metaPut = await putUserMeta(env, input.userId, {
        ...(metaEmail ? { email: metaEmail } : {}),
        updatedAt: now
      })
      if (!metaPut.ok) {
        await deleteDeviceTokenRecord(env, deviceToken)
        return metaPut
      }

      return {
        ok: true,
        deviceToken,
        deviceId: existingRecord.deviceId,
        userId: input.userId,
        email: metaEmail
      }
    }
  }

  if (listed.devices.length >= DEVICE_CAP_PER_USER) {
    warn('[DeviceAuth] 设备数已达上限，拒绝签发', {
      userId: input.userId,
      count: listed.devices.length,
      cap: DEVICE_CAP_PER_USER
    })
    return { ok: false, error: 'device_limit_reached' }
  }

  const deviceToken = createDeviceToken()
  const deviceId = crypto.randomUUID()

  const record: DeviceTokenRecord = {
    deviceId,
    userId: input.userId,
    createdAt: now,
    lastSeenAt: now,
    deviceLabel,
    platform,
    ...(input.extensionId?.trim() ? { extensionId: input.extensionId.trim() } : {}),
    ...(browserVersion ? { browserVersion } : {}),
    ...(installId ? { installId } : {})
  }

  const putTok = await putDeviceTokenRecord(env, deviceToken, record)
  if (!putTok.ok) return putTok

  const index = await getUserDevicesIndex(env, input.userId)
  index.devices.push({
    deviceId,
    deviceLabel,
    platform,
    createdAt: now,
    lastSeenAt: now,
    tokenKeySuffix: deviceToken.slice(-8),
    deviceToken
  })
  const putIdx = await putUserDevicesIndex(env, input.userId, index)
  if (!putIdx.ok) {
    await deleteDeviceTokenRecord(env, deviceToken)
    return putIdx
  }

  const existingMeta = await getUserMeta(env, input.userId)
  const metaEmail = email ?? existingMeta?.email ?? null
  const metaPut = await putUserMeta(env, input.userId, {
    ...(metaEmail ? { email: metaEmail } : {}),
    updatedAt: now
  })
  if (!metaPut.ok) {
    await deleteDeviceTokenRecord(env, deviceToken)
    const rolled = await getUserDevicesIndex(env, input.userId)
    rolled.devices = rolled.devices.filter(d => d.deviceId !== deviceId)
    await putUserDevicesIndex(env, input.userId, rolled)
    return metaPut
  }

  return {
    ok: true,
    deviceToken,
    deviceId,
    userId: input.userId,
    email: metaEmail
  }
}

/**
 * 按 deviceId 撤销（仅限 ownerUserId 名下）。
 * 不存在 / 非本人 → not_found（不泄露归属）。
 */
export async function revokeDeviceById(
  env: Env,
  ownerUserId: string,
  deviceId: string
): Promise<
  | { ok: true; revoked: true; deviceToken: string }
  | { ok: true; revoked: false; reason: 'not_found' }
  | { ok: false; error: 'kv_unavailable' }
> {
  if (!env.AI_USAGE_KV) return { ok: false, error: 'kv_unavailable' }
  const trimmedId = deviceId.trim()
  if (!trimmedId) {
    return { ok: true, revoked: false, reason: 'not_found' }
  }

  const index = await getUserDevicesIndex(env, ownerUserId)
  const entry = index.devices.find(d => d.deviceId === trimmedId)
  const token = entry?.deviceToken?.trim()
  if (!token) {
    return { ok: true, revoked: false, reason: 'not_found' }
  }

  let record: DeviceTokenRecord | null
  try {
    record = await getDeviceTokenRecord(env, token)
  } catch (err) {
    if (isDeviceTokenKvUnavailableError(err)) {
      return { ok: false, error: 'kv_unavailable' }
    }
    throw err
  }
  if (!record || record.userId !== ownerUserId || record.deviceId !== trimmedId) {
    // 索引漂移：清掉该行
    index.devices = index.devices.filter(d => d.deviceId !== trimmedId)
    await putUserDevicesIndex(env, ownerUserId, index)
    return { ok: true, revoked: false, reason: 'not_found' }
  }

  await deleteDeviceTokenRecord(env, token)
  index.devices = index.devices.filter(d => d.deviceId !== trimmedId)
  await putUserDevicesIndex(env, ownerUserId, index)
  return { ok: true, revoked: true, deviceToken: token }
}

/**
 * 按 deviceId 改名（仅限本人；空名 → invalid_name）。
 */
export async function renameDeviceById(
  env: Env,
  ownerUserId: string,
  deviceId: string,
  rawName: string
): Promise<
  | { ok: true; device: DeviceListItem }
  | { ok: true; notFound: true }
  | { ok: false; error: 'kv_unavailable' | 'kv_put_failed' | 'invalid_name' }
> {
  if (!env.AI_USAGE_KV) return { ok: false, error: 'kv_unavailable' }
  const name = rawName.trim()
  if (!name || name.length > DEVICE_LABEL_MAX_LEN) {
    return { ok: false, error: 'invalid_name' }
  }

  const trimmedId = deviceId.trim()
  const index = await getUserDevicesIndex(env, ownerUserId)
  const entryIndex = index.devices.findIndex(d => d.deviceId === trimmedId)
  if (entryIndex < 0) {
    return { ok: true, notFound: true }
  }
  const entry = index.devices[entryIndex]!
  const token = entry.deviceToken?.trim()
  if (!token) {
    return { ok: true, notFound: true }
  }

  let record: DeviceTokenRecord | null
  try {
    record = await getDeviceTokenRecord(env, token)
  } catch (err) {
    if (isDeviceTokenKvUnavailableError(err)) {
      return { ok: false, error: 'kv_unavailable' }
    }
    throw err
  }
  if (!record || record.userId !== ownerUserId || record.deviceId !== trimmedId) {
    return { ok: true, notFound: true }
  }

  const updated: DeviceTokenRecord = { ...record, deviceLabel: name }
  const putTok = await putDeviceTokenRecord(env, token, updated)
  if (!putTok.ok) return putTok

  index.devices[entryIndex] = { ...entry, deviceLabel: name, deviceToken: token }
  const putIdx = await putUserDevicesIndex(env, ownerUserId, index)
  if (!putIdx.ok) return putIdx

  return {
    ok: true,
    device: toDeviceListItem(updated)
  }
}

/**
 * 撤销本设备：删 devtok + 从 user_devs 移除。
 * @returns 是否找到并删除
 */
export async function revokeDeviceTokenSelf(
  env: Env,
  token: string
): Promise<
  { ok: true; revoked: boolean; deviceId?: string } | { ok: false; error: 'kv_unavailable' }
> {
  if (!env.AI_USAGE_KV) return { ok: false, error: 'kv_unavailable' }
  let record: DeviceTokenRecord | null
  try {
    record = await getDeviceTokenRecord(env, token)
  } catch (err) {
    if (isDeviceTokenKvUnavailableError(err)) {
      return { ok: false, error: 'kv_unavailable' }
    }
    throw err
  }
  if (!record || record.revokedAt) {
    return { ok: true, revoked: false }
  }
  await deleteDeviceTokenRecord(env, token)
  const index = await getUserDevicesIndex(env, record.userId)
  index.devices = index.devices.filter(d => d.deviceId !== record.deviceId)
  await putUserDevicesIndex(env, record.userId, index)
  return { ok: true, revoked: true, deviceId: record.deviceId }
}
