/**
 * 内容提炼独立调用配额（与 Dreaming / 托管 Clue LLM 分桶）。
 * peek-then-commit：先探额，成功后再扣。
 * 月周期：Pro 跟订阅；Free 跟 UTC 自然月。
 */

import type { Env } from '../../types/env'
import {
  readPeriodUsageCount,
  resolveQuotaPeriodBinding,
  utcYearMonth
} from './quota-billing-cycle'

/** Free：每日 extract 调用上限。 */
export const AI_EXTRACT_FREE_DAILY_CAP = 5
/** Free：每月 extract 调用上限。 */
export const AI_EXTRACT_FREE_MONTHLY_QUOTA = 20
/** Pro：每日 extract 调用上限。 */
export const AI_EXTRACT_PRO_DAILY_CAP = 30
/** Pro：每月 extract 调用上限。 */
export const AI_EXTRACT_PRO_MONTHLY_QUOTA = 300

export type ExtractQuotaOptions = {
  isPro: boolean
  currentPeriodStart?: string | null
  currentPeriodEnd?: string | null
}

export type ExtractQuotaSnapshot = {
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

export function resolveExtractMonthlyQuota(env: Env, isPro: boolean): number {
  if (isPro) {
    return parsePositiveInt(env.AI_EXTRACT_PRO_MONTHLY_QUOTA, AI_EXTRACT_PRO_MONTHLY_QUOTA)
  }
  return parsePositiveInt(env.AI_EXTRACT_FREE_MONTHLY_QUOTA, AI_EXTRACT_FREE_MONTHLY_QUOTA)
}

export function resolveExtractDailyCap(env: Env, isPro: boolean): number {
  if (isPro) {
    return parsePositiveInt(env.AI_EXTRACT_PRO_DAILY_CAP, AI_EXTRACT_PRO_DAILY_CAP)
  }
  return parsePositiveInt(env.AI_EXTRACT_FREE_DAILY_CAP, AI_EXTRACT_FREE_DAILY_CAP)
}

function resolveOpts(isProOrOptions: boolean | ExtractQuotaOptions): ExtractQuotaOptions {
  return typeof isProOrOptions === 'boolean' ? { isPro: isProOrOptions } : isProOrOptions
}

function buildExtractPeriodKey(userId: string, cycleSuffix: string): string {
  // Free：extract_ai:u:m:YYYY-MM；Pro：extract_ai:u:p:YYYY-MM-DD
  if (cycleSuffix.startsWith('p:')) {
    return `extract_ai:${userId}:${cycleSuffix}`
  }
  return `extract_ai:${userId}:m:${cycleSuffix}`
}

function buildExtractLegacyKeys(userId: string, monthSuffixes: string[]): string[] {
  return monthSuffixes.map(suffix => `extract_ai:${userId}:m:${suffix}`)
}

function buildDayKey(userId: string, now: Date): string {
  return `extract_ai:${userId}:d:${utcDayKey(now)}`
}

export async function getExtractQuotaSnapshot(
  env: Env,
  userId: string,
  isProOrOptions: boolean | ExtractQuotaOptions,
  now: Date = new Date()
): Promise<ExtractQuotaSnapshot> {
  const opts = resolveOpts(isProOrOptions)
  const limit = resolveExtractMonthlyQuota(env, opts.isPro)
  const dailyLimit = resolveExtractDailyCap(env, opts.isPro)
  const binding = resolveQuotaPeriodBinding({
    isPro: opts.isPro,
    currentPeriodStart: opts.currentPeriodStart,
    currentPeriodEnd: opts.currentPeriodEnd,
    now
  })
  const monthKey = buildExtractPeriodKey(userId, binding.cycleSuffix)
  const dayKey = buildDayKey(userId, now)
  const kv = env.AI_USAGE_KV
  const used = kv
    ? await readPeriodUsageCount({
        get: key => kv.get(key),
        periodKey: monthKey,
        legacyKeys: buildExtractLegacyKeys(userId, binding.legacyMonthSuffixes),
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
export async function peekExtractQuota(
  env: Env,
  userId: string,
  isProOrOptions: boolean | ExtractQuotaOptions
): Promise<
  | { allowed: true; snapshot: ExtractQuotaSnapshot }
  | {
      allowed: false
      snapshot: ExtractQuotaSnapshot
      reason: 'quota_exceeded' | 'daily_cap_exceeded' | 'kv_not_configured'
    }
> {
  const opts = resolveOpts(isProOrOptions)
  if (!env.AI_USAGE_KV) {
    const snapshot = await getExtractQuotaSnapshot(env, userId, opts)
    return {
      allowed: false,
      reason: 'kv_not_configured',
      snapshot: { ...snapshot, remaining: 0, dailyRemaining: 0 }
    }
  }
  const snapshot = await getExtractQuotaSnapshot(env, userId, opts)
  if (snapshot.used >= snapshot.limit) {
    return { allowed: false, reason: 'quota_exceeded', snapshot }
  }
  if (snapshot.dailyUsed >= snapshot.dailyLimit) {
    return { allowed: false, reason: 'daily_cap_exceeded', snapshot }
  }
  return { allowed: true, snapshot }
}

/** 成功后扣 1 次（按 peek 时的 used 递增）。 */
export async function commitExtractQuota(
  env: Env,
  peeked: ExtractQuotaSnapshot
): Promise<ExtractQuotaSnapshot> {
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
export function buildExtractLegacyCalendarKeyForTests(userId: string, date = new Date()): string {
  const ym = utcYearMonth(date) ?? '1970-01'
  return `extract_ai:${userId}:m:${ym}`
}
