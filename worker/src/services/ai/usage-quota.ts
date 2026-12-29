/**
 * 托管 LLM 配额服务：Free/Pro 月度+日盖。
 * peek-then-commit：先探额，成功后再扣。
 * 测试账号可通过 AI_HOSTED_QUOTA_EXEMPT_USER_IDS 豁免拒绝（仍计数）。
 *
 * 月周期：Pro = 订阅 current_period_*；Free = UTC 自然月；试用终身另档。
 */

import {
  buildDailyUsageKey,
  isQuotaExemptUser,
  resolveHostedDailyCap,
  resolveHostedMonthlyQuota
} from '../../config/ai-hosted'
import type { Env } from '../../types/env'
import { error as logError } from '../../utils/logger'
import {
  nextUtcMonthBoundaryIso,
  readPeriodUsageCount,
  resolveQuotaPeriodBinding
} from './quota-billing-cycle'

export { nextUtcMonthBoundaryIso }

export interface HostedQuotaSnapshot {
  used: number
  limit: number
  remaining: number
  monthKey: string
  /** peek 时的 UTC 日键；commit 必须写回此键，禁止按 commit 墙钟重算（跨午夜锁死）。 */
  dayKey: string
  dailyUsed: number
  dailyLimit: number
  dailyRemaining: number
  tier: 'free' | 'pro'
  /**
   * 本周期终点 ISO（Pro = 订阅续订/到期日；Free = 下个 UTC 自然月界；缺省兼容旧客户端）。
   * 设置页不展示本字段；UI 续订日只读订阅快照。
   */
  resetsAt: string | null
}

export type HostedQuotaOptions = {
  isPro: boolean
  /** Pro 订阅周期起点；与 end 成对传入以免热路径再查库 */
  currentPeriodStart?: string | null
  /** Pro 订阅周期终点（= 续订/到期日） */
  currentPeriodEnd?: string | null
}

type HostedQuotaDeniedReason = 'quota_exceeded' | 'daily_cap_exceeded' | 'kv_not_configured'

function resolveOpts(isProOrOptions: boolean | HostedQuotaOptions): HostedQuotaOptions {
  return typeof isProOrOptions === 'boolean' ? { isPro: isProOrOptions } : isProOrOptions
}

function buildHostedPeriodKey(userId: string, cycleSuffix: string): string {
  return `ai_usage:${userId}:${cycleSuffix}`
}

function buildHostedLegacyKeys(userId: string, monthSuffixes: string[]): string[] {
  return monthSuffixes.map(suffix => `ai_usage:${userId}:${suffix}`)
}

/**
 * 读取配额快照（不递增）。
 * 豁免账号：limit/dailyLimit 展示为 Number.MAX_SAFE_INTEGER；used 仍为真实计数。
 */
export async function getHostedQuotaSnapshot(
  env: Env,
  userId: string,
  isProOrOptions: boolean | HostedQuotaOptions,
  /** 墙钟（单测注入跨日；默认 now） */
  now: Date = new Date()
): Promise<HostedQuotaSnapshot> {
  const opts = resolveOpts(isProOrOptions)

  const isPro = opts.isPro
  const exempt = isQuotaExemptUser(env, userId)
  const limit = exempt ? Number.MAX_SAFE_INTEGER : resolveHostedMonthlyQuota(env, isPro)
  const dailyLimit = exempt ? Number.MAX_SAFE_INTEGER : resolveHostedDailyCap(env, isPro)
  const binding = resolveQuotaPeriodBinding({
    isPro,
    currentPeriodStart: opts.currentPeriodStart,
    currentPeriodEnd: opts.currentPeriodEnd,
    now
  })
  const monthKey = buildHostedPeriodKey(userId, binding.cycleSuffix)
  const dayKey = buildDailyUsageKey(userId, now)
  const kv = env.AI_USAGE_KV
  const used = kv
    ? await readPeriodUsageCount({
        get: key => kv.get(key),
        periodKey: monthKey,
        legacyKeys: buildHostedLegacyKeys(userId, binding.legacyMonthSuffixes),
        seedFromLegacy: binding.seedFromLegacy
      })
    : 0
  const dayRaw = kv ? await kv.get(dayKey) : null
  const dailyUsed = Number.parseInt(dayRaw ?? '0', 10) || 0

  return {
    used,
    limit,
    remaining: Math.max(0, limit - used),
    monthKey,
    dayKey,
    dailyUsed,
    dailyLimit,
    dailyRemaining: Math.max(0, dailyLimit - dailyUsed),
    tier: isPro ? 'pro' : 'free',
    resetsAt: binding.resetsAt
  }
}

function kvMissingSnapshot(
  env: Env,
  userId: string,
  opts: HostedQuotaOptions
): HostedQuotaSnapshot {
  const limit = resolveHostedMonthlyQuota(env, opts.isPro)
  const dailyLimit = resolveHostedDailyCap(env, opts.isPro)
  const now = new Date()
  const binding = resolveQuotaPeriodBinding({
    isPro: opts.isPro,
    currentPeriodStart: opts.currentPeriodStart,
    currentPeriodEnd: opts.currentPeriodEnd,
    now
  })
  return {
    used: 0,
    limit,
    remaining: 0,
    monthKey: buildHostedPeriodKey(userId, binding.cycleSuffix),
    dayKey: buildDailyUsageKey(userId, now),
    dailyUsed: 0,
    dailyLimit,
    dailyRemaining: 0,
    tier: opts.isPro ? 'pro' : 'free',
    resetsAt: binding.resetsAt
  }
}

/**
 * 只读探额：不写 KV。
 * 未绑定 AI_USAGE_KV 时拒绝（避免无上限调用）；豁免不绕过 kv_not_configured。
 * 豁免账号跳过 quota_exceeded / daily_cap_exceeded，仍允许后续 commit 计数。
 */
export async function peekHostedQuota(
  env: Env,
  userId: string,
  isProOrOptions: boolean | HostedQuotaOptions
): Promise<
  | { allowed: true; snapshot: HostedQuotaSnapshot }
  | {
      allowed: false
      snapshot: HostedQuotaSnapshot
      reason: HostedQuotaDeniedReason
    }
> {
  const opts = resolveOpts(isProOrOptions)

  if (!env.AI_USAGE_KV) {
    return {
      allowed: false,
      reason: 'kv_not_configured',
      snapshot: kvMissingSnapshot(env, userId, opts)
    }
  }

  const exempt = isQuotaExemptUser(env, userId)
  const snapshot = await getHostedQuotaSnapshot(env, userId, opts)

  if (!exempt && snapshot.used >= snapshot.limit) {
    return { allowed: false, reason: 'quota_exceeded', snapshot }
  }
  if (!exempt && snapshot.dailyUsed >= snapshot.dailyLimit) {
    return { allowed: false, reason: 'daily_cap_exceeded', snapshot }
  }

  return { allowed: true, snapshot }
}

/**
 * 成功后扣 1 次。
 * commit 前 re-get 合并（与试用同口径）：避免 peek→commit 窗口并发丢账。
 * 写回 **peek 快照上的 monthKey/dayKey**（禁止按 commit 墙钟重算日键，跨 UTC 午夜会锁死次日）。
 * 豁免账号照常计数，永不因配额拒绝（拒绝只发生在 peek）。
 * 双 kv.put 并行；put 失败 fail-open（记 error，仍返回递增快照，不推翻上游成功响应）。
 */
export async function commitHostedQuota(
  env: Env,
  userId: string,
  peeked: HostedQuotaSnapshot,
  isProOrOptions: boolean | HostedQuotaOptions
): Promise<HostedQuotaSnapshot> {
  void resolveOpts(isProOrOptions)
  const kv = env.AI_USAGE_KV
  if (!kv) {
    return peeked
  }

  // re-get：以落盘当下计数 +1，避免陈旧 peeked.used 覆盖并发增量
  let baseUsed = peeked.used
  let baseDailyUsed = peeked.dailyUsed
  try {
    const [monthRaw, dayRaw] = await Promise.all([kv.get(peeked.monthKey), kv.get(peeked.dayKey)])
    // 周期键已落盘 → 用盘面；尚未写入 → 保留 peek 承接值（含迁移浅拷贝）
    if (monthRaw != null) {
      baseUsed = Number.parseInt(monthRaw, 10) || 0
    }
    baseDailyUsed = Number.parseInt(dayRaw ?? '0', 10) || 0
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    logError('hosted_quota_commit_reget_failed', {
      userId,
      monthKey: peeked.monthKey,
      dayKey: peeked.dayKey,
      detail
    })
    // re-get 失败：回落 peeked（仍可能丢并发账，但优于阻断上游成功响应）
  }

  const nextUsed = baseUsed + 1
  const nextDailyUsed = baseDailyUsed + 1
  const next: HostedQuotaSnapshot = {
    ...peeked,
    used: nextUsed,
    remaining: Math.max(0, peeked.limit - nextUsed),
    dailyUsed: nextDailyUsed,
    dailyRemaining: Math.max(0, peeked.dailyLimit - nextDailyUsed)
  }

  // 月键 40 天 TTL：覆盖月末/跨月订阅周期滞留；日键写 peek 日键（非 commit 墙钟）
  try {
    await Promise.all([
      kv.put(peeked.monthKey, String(nextUsed), {
        expirationTtl: 40 * 24 * 3600
      }),
      kv.put(peeked.dayKey, String(nextDailyUsed), {
        expirationTtl: 60 * 60 * 48
      })
    ])
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err)
    logError('hosted_quota_commit_kv_failed', {
      userId,
      monthKey: peeked.monthKey,
      dayKey: peeked.dayKey,
      nextUsed,
      nextDailyUsed,
      detail
    })
    // fail-open：上游已成功；响应仍带递增快照口径，KV 可能落后
  }

  return next
}
