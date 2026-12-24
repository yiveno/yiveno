/**
 * 跨端 tier 枚举单点。
 * - SubscriptionTier：订阅投影（与 @yiveno/types Subscription 对齐）
 * - HostedQuotaTier：托管 AI 配额档（含 anonymous / trial）
 */

/** 订阅层级（云端 subscriptions.tier） */
export const SUBSCRIPTION_TIERS = ['free', 'pro', 'premium'] as const
export type SubscriptionTier = (typeof SUBSCRIPTION_TIERS)[number]

/** 托管配额档：正式 free/pro；anonymous=遗留匿名；trial=安装级试用令牌 */
export const HOSTED_QUOTA_TIERS = ['free', 'pro', 'anonymous', 'trial'] as const
export type HostedQuotaTier = (typeof HOSTED_QUOTA_TIERS)[number]
