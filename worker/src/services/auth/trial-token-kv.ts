/**
 * 安装级试用令牌（ytt_）KV：无 userId、无同步、无 owner 桶；
 * 只放行 hosted LLM / embed / 配额只读。计数存在令牌记录内（按 installId 幂等）。
 */

import type { Env } from '../../types/env'
import { resolveHostedAnonymousLifetimeQuota } from '../../config/ai-hosted'
import { error as logError, warn } from '../../utils/logger'

/** Bearer / 存储前缀（与 ydt_ device / JWT 区分） */
export const TRIAL_TOKEN_PREFIX = 'ytt_' as const

const TRIALTOK_PREFIX = 'trialtok:' as const
const INSTALL_TRIAL_PREFIX = 'install_trial:' as const

/** 试用 embed 终身上限（与匿名档同数；线索 15→500 同比例 30→1000） */
// 开发期临时放大（2026-12-19）；上线前恢复 30
export const TRIAL_EMBED_LIFETIME_QUOTA = 1000

/** 试用令牌权威记录（计数在此；无 userId） */
export type TrialTokenRecord = {
  installId: string
  createdAt: string
  hostedUsed: number
  embedUsed: number
  revokedAt?: string
}

/** installId → 已签发 token 索引（同安装幂等） */
export type InstallTrialIndex = {
  trialToken: string
  createdAt: string
}

/** 生成 opaque 试用令牌：`ytt_` + 64 hex */
export function createTrialToken(): string {
  const hex = `${crypto.randomUUID().replace(/-/g, '')}${crypto.randomUUID().replace(/-/g, '')}`
  return `${TRIAL_TOKEN_PREFIX}${hex}`
}

export function isTrialTokenFormat(token: string): boolean {
  return /^ytt_[0-9a-f]{64}$/i.test(token)
}

export function trialTokenKvKey(token: string): string {
  return `${TRIALTOK_PREFIX}${token}`
}

export function installTrialKvKey(installId: string): string {
  return `${INSTALL_TRIAL_PREFIX}${installId}`
}

/** 日志用：只暴露末 4 字符 */
export function trialTokenLogSuffix(token: string): string {
  return token.slice(-4)
}

function resolveEmbedLifetimeLimit(env: Env): number {
  const parsed = Number.parseInt(env.AI_EMBED_ANONYMOUS_LIFETIME_LIMIT ?? '', 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : TRIAL_EMBED_LIFETIME_QUOTA
}

export function resolveTrialHostedLimit(env: Env): number {
  return resolveHostedAnonymousLifetimeQuota(env)
}

export function resolveTrialEmbedLimit(env: Env): number {
  return resolveEmbedLifetimeLimit(env)
}

/** KV 读失败（与「无此 token」区分；勿再折成 null → 401）。 */
export class TrialTokenKvUnavailableError extends Error {
  readonly code = 'auth_unavailable' as const
  constructor() {
    super('auth_unavailable')
    this.name = 'TrialTokenKvUnavailableError'
  }
}

export function isTrialTokenKvUnavailableError(
  error: unknown
): error is TrialTokenKvUnavailableError {
  return error instanceof TrialTokenKvUnavailableError
}

function parseTrialRecord(raw: string): TrialTokenRecord | null {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      typeof (parsed as TrialTokenRecord).installId !== 'string' ||
      typeof (parsed as TrialTokenRecord).createdAt !== 'string' ||
      typeof (parsed as TrialTokenRecord).hostedUsed !== 'number' ||
      typeof (parsed as TrialTokenRecord).embedUsed !== 'number'
    ) {
      return null
    }
    const record = parsed as TrialTokenRecord
    return {
      installId: record.installId,
      createdAt: record.createdAt,
      hostedUsed: Math.max(0, Math.floor(record.hostedUsed) || 0),
      embedUsed: Math.max(0, Math.floor(record.embedUsed) || 0),
      ...(typeof record.revokedAt === 'string' ? { revokedAt: record.revokedAt } : {})
    }
  } catch {
    return null
  }
}

export async function getTrialTokenRecord(
  env: Env,
  token: string
): Promise<TrialTokenRecord | null> {
  const kv = env.AI_USAGE_KV
  if (!kv) return null
  try {
    const raw = await kv.get(trialTokenKvKey(token))
    if (!raw) return null
    return parseTrialRecord(raw)
  } catch (err) {
    // JSON 损坏由 parseTrialRecord 返 null；此处仅 KV 传输/绑定故障
    if (err instanceof SyntaxError) {
      warn('[TrialAuth] 读取 trialtok 解析失败')
      return null
    }
    warn('[TrialAuth] 读取 trialtok 失败（KV 不可用）')
    throw new TrialTokenKvUnavailableError()
  }
}

export async function putTrialTokenRecord(
  env: Env,
  token: string,
  record: TrialTokenRecord
): Promise<{ ok: true } | { ok: false; error: 'kv_unavailable' | 'kv_put_failed' }> {
  const kv = env.AI_USAGE_KV
  if (!kv) return { ok: false, error: 'kv_unavailable' }
  try {
    await kv.put(trialTokenKvKey(token), JSON.stringify(record))
    return { ok: true }
  } catch {
    warn('[TrialAuth] 写入 trialtok 失败', {
      installId: record.installId,
      tokenSuffix: trialTokenLogSuffix(token)
    })
    return { ok: false, error: 'kv_put_failed' }
  }
}

export async function getInstallTrialIndex(
  env: Env,
  installId: string
): Promise<InstallTrialIndex | null> {
  const kv = env.AI_USAGE_KV
  if (!kv) return null
  try {
    const raw = await kv.get(installTrialKvKey(installId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as unknown
    if (
      typeof parsed !== 'object' ||
      parsed === null ||
      typeof (parsed as InstallTrialIndex).trialToken !== 'string' ||
      typeof (parsed as InstallTrialIndex).createdAt !== 'string'
    ) {
      return null
    }
    return parsed as InstallTrialIndex
  } catch (err) {
    if (err instanceof SyntaxError) {
      warn('[TrialAuth] 读取 install_trial 解析失败', { installId })
      return null
    }
    warn('[TrialAuth] 读取 install_trial 失败（KV 不可用）', { installId })
    throw new TrialTokenKvUnavailableError()
  }
}

export async function putInstallTrialIndex(
  env: Env,
  installId: string,
  index: InstallTrialIndex
): Promise<{ ok: true } | { ok: false; error: 'kv_unavailable' | 'kv_put_failed' }> {
  const kv = env.AI_USAGE_KV
  if (!kv) return { ok: false, error: 'kv_unavailable' }
  try {
    await kv.put(installTrialKvKey(installId), JSON.stringify(index))
    return { ok: true }
  } catch {
    warn('[TrialAuth] 写入 install_trial 失败', { installId })
    return { ok: false, error: 'kv_put_failed' }
  }
}

/** 试用 hosted 配额快照（终身档；daily* 镜像终身数，与匿名契约对齐） */
export type TrialHostedQuotaSnapshot = {
  used: number
  limit: number
  remaining: number
  monthKey: 'lifetime'
  dailyUsed: number
  dailyLimit: number
  dailyRemaining: number
  tier: 'trial'
  resetsAt: null
}

export function trialHostedSnapshotFromRecord(
  env: Env,
  record: TrialTokenRecord
): TrialHostedQuotaSnapshot {
  const limit = resolveTrialHostedLimit(env)
  const used = record.hostedUsed
  const remaining = Math.max(0, limit - used)
  return {
    used,
    limit,
    remaining,
    monthKey: 'lifetime',
    dailyUsed: used,
    dailyLimit: limit,
    dailyRemaining: remaining,
    tier: 'trial',
    resetsAt: null
  }
}

export type TrialEmbedQuotaSnapshot = {
  used: number
  limit: number
  remaining: number
}

export function trialEmbedSnapshotFromRecord(
  env: Env,
  record: TrialTokenRecord
): TrialEmbedQuotaSnapshot {
  const limit = resolveTrialEmbedLimit(env)
  const used = record.embedUsed
  return { used, limit, remaining: Math.max(0, limit - used) }
}

/**
 * 试用 hosted 探额（不写）。
 */
export function peekTrialHostedQuota(
  env: Env,
  record: TrialTokenRecord
):
  | { allowed: true; snapshot: TrialHostedQuotaSnapshot }
  | { allowed: false; snapshot: TrialHostedQuotaSnapshot; reason: 'quota_exceeded' } {
  const snapshot = trialHostedSnapshotFromRecord(env, record)
  if (snapshot.used >= snapshot.limit) {
    return { allowed: false, snapshot, reason: 'quota_exceeded' }
  }
  return { allowed: true, snapshot }
}

/** 试用 commit 结果：快照 + 合并后最新 record（回包对侧配额须用此 record，禁鉴权陈旧 trialRecord）。 */
export type TrialQuotaCommitResult<TSnapshot> = {
  snapshot: TSnapshot
  record: TrialTokenRecord
}

/**
 * 试用 hosted 成功后 +1。
 * commit 前重新 get 合并：避免鉴权时陈旧 record 整包覆盖抹掉 embed 并发增量。
 * kv.put 失败 fail-open（记 error，仍返回合并后快照，不推翻上游成功）。
 */
export async function commitTrialHostedQuota(
  env: Env,
  token: string,
  record: TrialTokenRecord
): Promise<TrialQuotaCommitResult<TrialHostedQuotaSnapshot>> {
  const fresh = (await getTrialTokenRecord(env, token)) ?? record
  const next: TrialTokenRecord = {
    ...fresh,
    hostedUsed: fresh.hostedUsed + 1
  }
  const put = await putTrialTokenRecord(env, token, next)
  if (put.ok === false) {
    logError('trial_hosted_quota_commit_kv_failed', {
      installId: next.installId,
      tokenSuffix: trialTokenLogSuffix(token),
      error: put.error,
      hostedUsed: next.hostedUsed,
      embedUsed: next.embedUsed
    })
  }
  return {
    snapshot: trialHostedSnapshotFromRecord(env, next),
    record: next
  }
}

/**
 * 试用 embed 探额（不写）。
 */
export function peekTrialEmbedQuota(
  env: Env,
  record: TrialTokenRecord
):
  | { allowed: true; snapshot: TrialEmbedQuotaSnapshot }
  | { allowed: false; snapshot: TrialEmbedQuotaSnapshot; reason: 'quota_exceeded' } {
  const snapshot = trialEmbedSnapshotFromRecord(env, record)
  if (snapshot.used >= snapshot.limit) {
    return { allowed: false, snapshot, reason: 'quota_exceeded' }
  }
  return { allowed: true, snapshot }
}

/**
 * 试用 embed 成功后 +1。
 * 同 hosted：commit 前 re-get 合并；kv.put 失败 fail-open。
 */
export async function commitTrialEmbedQuota(
  env: Env,
  token: string,
  record: TrialTokenRecord
): Promise<TrialQuotaCommitResult<TrialEmbedQuotaSnapshot>> {
  const fresh = (await getTrialTokenRecord(env, token)) ?? record
  const next: TrialTokenRecord = {
    ...fresh,
    embedUsed: fresh.embedUsed + 1
  }
  const put = await putTrialTokenRecord(env, token, next)
  if (put.ok === false) {
    logError('trial_embed_quota_commit_kv_failed', {
      installId: next.installId,
      tokenSuffix: trialTokenLogSuffix(token),
      error: put.error,
      hostedUsed: next.hostedUsed,
      embedUsed: next.embedUsed
    })
  }
  return {
    snapshot: trialEmbedSnapshotFromRecord(env, next),
    record: next
  }
}
