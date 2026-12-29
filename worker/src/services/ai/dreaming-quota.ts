/**
 * Dreaming 独立调用配额（与托管 Clue LLM 分桶，保护 Capture enrichment / Recall）。
 * peek-then-commit：先探额，成功后再扣。
 * 月周期：Pro 跟订阅；Free 跟 UTC 自然月。
 */

import type { Env } from '../../types/env'
import {
  readPeriodUsageCount,
  resolveQuotaPeriodBinding,
  utcYearMonth
} from './quota-billing-cycle'

/** Free：每日 dreaming 调用上限。 */
export const AI_DREAMING_FREE_DAILY_CAP = 5
/** Free：每月 dreaming 调用上限。 */
export const AI_DREAMING_FREE_MONTHLY_QUOTA = 20
/** Pro：每日 dreaming 调用上限。 */
export const AI_DREAMING_PRO_DAILY_CAP = 30
/** Pro：每月 dreaming 调用上限。 */
export const AI_DREAMING_PRO_MONTHLY_QUOTA = 300

export type DreamingQuotaOptions = {
  isPro: boolean
  currentPeriodStart?: string | null
  currentPeriodEnd?: string | null
}

export type DreamingQuotaSnapshot = {
  used: number
  limit: number
  remaining: number
  dailyUsed: number
  dailyLimit: number
  dailyRemaining: number
  monthKey: string
  dayKey: string
  tier: 'free' | 'pro'
}

function utcDayKey(date = new Date()): string {
  const year = date.getUTCFullYear()
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  const day = String(date.getUTCDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const n = Number.parseInt(raw ?? '', 10)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

export function resolveDreamingMonthlyQuota(env: Env, isPro: boolean): number {
  if (isPro) {
    return parsePositiveInt(env.AI_DREAMING_PRO_MONTHLY_QUOTA, AI_DREAMING_PRO_MONTHLY_QUOTA)
  }
  return parsePositiveInt(env.AI_DREAMING_FREE_MONTHLY_QUOTA, AI_DREAMING_FREE_MONTHLY_QUOTA)
}

export function resolveDreamingDailyCap(env: Env, isPro: boolean): number {
  if (isPro) {
    return parsePositiveInt(env.AI_DREAMING_PRO_DAILY_CAP, AI_DREAMING_PRO_DAILY_CAP)
  }
  return parsePositiveInt(env.AI_DREAMING_FREE_DAILY_CAP, AI_DREAMING_FREE_DAILY_CAP)
}

function resolveOpts(isProOrOptions: boolean | DreamingQuotaOptions): DreamingQuotaOptions {
  return typeof isProOrOptions === 'boolean' ? { isPro: isProOrOptions } : isProOrOptions
}

function buildDreamingPeriodKey(userId: string, cycleSuffix: string): string {
  if (cycleSuffix.startsWith('p:')) {
    return `dreaming_ai:${userId}:${cycleSuffix}`
  }
  return `dreaming_ai:${userId}:m:${cycleSuffix}`
}

function buildDreamingLegacyKeys(userId: string, monthSuffixes: string[]): string[] {
  return monthSuffixes.map(suffix => `dreaming_ai:${userId}:m:${suffix}`)
}

function buildDayKey(userId: string, now: Date): string {
  return `dreaming_ai:${userId}:d:${utcDayKey(now)}`
}

export async function getDreamingQuotaSnapshot(
  env: Env,
  userId: string,
  isProOrOptions: boolean | DreamingQuotaOptions,
  now: Date = new Date()
): Promise<DreamingQuotaSnapshot> {
  const opts = resolveOpts(isProOrOptions)
  const limit = resolveDreamingMonthlyQuota(env, opts.isPro)
  const dailyLimit = resolveDreamingDailyCap(env, opts.isPro)
  const binding = resolveQuotaPeriodBinding({
    isPro: opts.isPro,
    currentPeriodStart: opts.currentPeriodStart,
    currentPeriodEnd: opts.currentPeriodEnd,
    now
  })
  const monthKey = buildDreamingPeriodKey(userId, binding.cycleSuffix)
  const dayKey = buildDayKey(userId, now)
  const kv = env.AI_USAGE_KV
  const used = kv
    ? await readPeriodUsageCount({
        get: key => kv.get(key),
        periodKey: monthKey,
        legacyKeys: buildDreamingLegacyKeys(userId, binding.legacyMonthSuffixes),
        seedFromLegacy: binding.seedFromLegacy
      })
    : 0
  const dayRaw = kv ? await kv.get(dayKey) : null
  const dailyUsed = Number.parseInt(dayRaw ?? '0', 10) || 0
  return {
    used,
    limit,
    remaining: Math.max(0, limit - used),
    dailyUsed,
    dailyLimit,
    dailyRemaining: Math.max(0, dailyLimit - dailyUsed),
    monthKey,
    dayKey,
    tier: opts.isPro ? 'pro' : 'free'
  }
}

/** 只读探额：不写 KV。 */
export async function peekDreamingQuota(
  env: Env,
  userId: string,
  isProOrOptions: boolean | DreamingQuotaOptions
): Promise<
  | { allowed: true; snapshot: DreamingQuotaSnapshot }
  | {
      allowed: false
      snapshot: DreamingQuotaSnapshot
      reason: 'quota_exceeded' | 'daily_cap_exceeded' | 'kv_not_configured'
    }
> {
  const opts = resolveOpts(isProOrOptions)
  if (!env.AI_USAGE_KV) {
    const snapshot = await getDreamingQuotaSnapshot(env, userId, opts)
    return {
      allowed: false,
      reason: 'kv_not_configured',
      snapshot: { ...snapshot, remaining: 0, dailyRemaining: 0 }
    }
  }
  const snapshot = await getDreamingQuotaSnapshot(env, userId, opts)
  if (snapshot.used >= snapshot.limit) {
    return { allowed: false, reason: 'quota_exceeded', snapshot }
  }
  if (snapshot.dailyUsed >= snapshot.dailyLimit) {
    return { allowed: false, reason: 'daily_cap_exceeded', snapshot }
  }
  return { allowed: true, snapshot }
}

/**
 * 是否应为本批记账：至少一条来源产出有效命题（status=ok）。
 * 全 dropped / omitted / empty → 不记账（peek 未写 KV，等同释放预留）。
 */
export function shouldCommitDreamingQuotaForResults(
  results: ReadonlyArray<{ status: string }>
): boolean {
  return results.some(row => row.status === 'ok')
}

/** 成功后扣 1 次（按 peek 时的 used 递增）。 */
export async function commitDreamingQuota(
  env: Env,
  peeked: DreamingQuotaSnapshot
): Promise<DreamingQuotaSnapshot> {
  const kv = env.AI_USAGE_KV
  if (!kv) {
    return peeked
  }
  let baseUsed = peeked.used
  const monthRaw = await kv.get(peeked.monthKey)
  if (monthRaw != null) {
    baseUsed = Number.parseInt(monthRaw, 10) || 0
  }
  const nextUsed = baseUsed + 1
  const nextDailyUsed = peeked.dailyUsed + 1
  // 月键 40 天 TTL：覆盖月末边界滞留；日键另计
  await kv.put(peeked.monthKey, String(nextUsed), { expirationTtl: 40 * 24 * 3600 })
  await kv.put(peeked.dayKey, String(nextDailyUsed), { expirationTtl: 60 * 60 * 48 })
  return {
    ...peeked,
    used: nextUsed,
    remaining: Math.max(0, peeked.limit - nextUsed),
    dailyUsed: nextDailyUsed,
    dailyRemaining: Math.max(0, peeked.dailyLimit - nextDailyUsed)
  }
}

/** 单测：当前自然月旧键形。 */
export function buildDreamingLegacyCalendarKeyForTests(userId: string, date = new Date()): string {
  const ym = utcYearMonth(date) ?? '1970-01'
  return `dreaming_ai:${userId}:m:${ym}`
}
