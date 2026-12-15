import type { BillingPlanId } from '@yiveno/types'
import { z } from 'zod'

export type { BillingPlanId }

/**
 * 订阅层级（与云端 subscriptions.tier 对齐）。
 * - free：免费
 * - pro：Pro
 * - premium：Premium（预留不售；对外不展示）
 */
export const SubscriptionTierSchema = z.enum([
  'free', // 免费
  'pro', // Pro
  'premium' // Premium（预留不售）
])

/**
 * 订阅状态。
 * - inactive：无有效订阅
 * - active：有效
 * - past_due：逾期
 * - cancelled：已取消
 * - expired：已过期
 * - paused：已暂停
 */
export const SubscriptionStatusSchema = z.enum([
  'inactive', // 无订阅
  'active', // 有效
  'past_due', // 逾期
  'cancelled', // 已取消
  'expired', // 已过期
  'paused' // 已暂停
])

/**
 * 计费套餐 id（与 `@yiveno/types` BillingPlanId 对齐）。
 * 旧本地快照 / 旧 Worker 可缺此字段 → 按未知处理，只显示通用 Pro 文案。
 */
export const BillingPlanIdSchema = z.enum([
  'pro_monthly', // 标准月付
  'pro_annual', // 标准年付
  'founding_monthly', // Founding 月付
  'founding_annual' // Founding 年付
]) satisfies z.ZodType<BillingPlanId>

/** 扩展本地缓存的订阅快照（chrome.storage.local）。 */
export const SubscriptionSnapshotSchema = z.object({
  isPro: z.boolean(),
  tier: SubscriptionTierSchema,
  status: SubscriptionStatusSchema,
  // offset: true — Worker 透传 Supabase timestamptz 常带 +00:00；默认 datetime() 会拒，读存储失败 → 误判非 Pro
  currentPeriodEnd: z.string().datetime({ offset: true }).nullable(),
  cancelAtPeriodEnd: z.boolean(),
  /** 上次成功拉取时间（ISO）。 */
  fetchedAt: z.string().datetime({ offset: true }),
  /** 已知套餐；缺失 / null = 未知（勿猜月付/年付） */
  planId: BillingPlanIdSchema.nullable().optional()
})

export type SubscriptionSnapshot = z.infer<typeof SubscriptionSnapshotSchema>

export const SUBSCRIPTION_SNAPSHOT_STORAGE_KEY = 'yiveno.subscriptionSnapshot'

/**
 * 本地订阅快照最长可信龄。
 * 超过则视为未知：Pro 门禁须强制刷新；刷新失败按 Free 保守处理。
 */
export const SUBSCRIPTION_SNAPSHOT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

/**
 * 订阅快照软新鲜窗：窗内被动读零网络；超过后允许单飞刷新。
 * 与硬可信上限（7 天）分计。
 */
export const SUBSCRIPTION_SNAPSHOT_SOFT_FRESH_MS = 5 * 60 * 1000

/** 允许的时钟超前抖动；超过则视为未来时间戳 → 不新鲜。 */
export const CLOCK_SKEW_TOLERANCE_MS = 60_000

function readFetchedAtMs(snapshot: { fetchedAt?: string | null }): number | null {
  const raw = snapshot.fetchedAt
  if (typeof raw !== 'string' || !raw.trim()) {
    return null
  }
  const fetchedMs = Date.parse(raw)
  return Number.isNaN(fetchedMs) ? null : fetchedMs
}

/**
 * 负 age（fetchedAt 在未来）超过抖动容限 → 不可信。
 */
export function isFetchedAtWithinClockSkew(
  fetchedMs: number,
  nowMs = Date.now(),
  skewMs = CLOCK_SKEW_TOLERANCE_MS
): boolean {
  return fetchedMs - nowMs <= skewMs
}

/**
 * 快照是否仍在硬可信龄内（看 `fetchedAt`）。
 * 缺字段 / 非法日期 / 未来超容限 → 不新鲜（勿崩）。
 */
export function isSubscriptionSnapshotFresh(
  snapshot: { fetchedAt?: string | null },
  nowMs = Date.now()
): boolean {
  const fetchedMs = readFetchedAtMs(snapshot)
  if (fetchedMs == null) {
    return false
  }
  if (!isFetchedAtWithinClockSkew(fetchedMs, nowMs)) {
    return false
  }
  return nowMs - fetchedMs <= SUBSCRIPTION_SNAPSHOT_MAX_AGE_MS
}

/**
 * 快照是否仍在软新鲜窗内（5 分钟）。
 * 缺字段 / 非法日期 / 未来超容限 → 不新鲜。
 */
export function isSubscriptionSnapshotSoftFresh(
  snapshot: { fetchedAt?: string | null },
  nowMs = Date.now()
): boolean {
  const fetchedMs = readFetchedAtMs(snapshot)
  if (fetchedMs == null) {
    return false
  }
  if (!isFetchedAtWithinClockSkew(fetchedMs, nowMs)) {
    return false
  }
  return nowMs - fetchedMs <= SUBSCRIPTION_SNAPSHOT_SOFT_FRESH_MS
}

/** 刷新订阅快照失败（已登录但 Worker 不可用等）。 */
export class SubscriptionRefreshError extends Error {
  readonly code: string

  constructor(code: string) {
    super(code)
    this.name = 'SubscriptionRefreshError'
    this.code = code
  }
}

/** 未登录时的默认 Free 快照（signed_out；非 transient failure）。 */
export function createFreeSubscriptionSnapshot(
  nowIso = new Date().toISOString()
): SubscriptionSnapshot {
  return {
    isPro: false,
    tier: 'free',
    status: 'inactive',
    currentPeriodEnd: null,
    cancelAtPeriodEnd: false,
    fetchedAt: nowIso,
    planId: null
  }
}
