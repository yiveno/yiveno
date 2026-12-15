/**
 * account.context 领域载荷（Worker 与扩展共用 shape）。
 * 字段级部分失败：单字段 unknown + errorCode；身份无效整包 401。
 */

import { z } from 'zod'

import {
  BillingPlanIdSchema,
  SubscriptionStatusSchema,
  SubscriptionTierSchema
} from '@/core/identity/subscription-snapshot'

/** 订阅投影字段（与现有订阅读对齐）。 */
export const AccountContextSubscriptionSchema = z.object({
  isPro: z.boolean(),
  tier: SubscriptionTierSchema,
  status: SubscriptionStatusSchema,
  currentPeriodEnd: z.string().datetime({ offset: true }).nullable(),
  cancelAtPeriodEnd: z.boolean(),
  planId: BillingPlanIdSchema.nullable().optional()
})

export type AccountContextSubscription = z.infer<typeof AccountContextSubscriptionSchema>

/** 身份有效性。 */
export const AccountContextIdentitySchema = z.object({
  /** 当前 device token 对应账号是否有效 */
  valid: z.boolean(),
  /** 账号 UUID；invalid 时可缺 */
  userId: z.string().uuid().optional()
})

export type AccountContextIdentity = z.infer<typeof AccountContextIdentitySchema>

/**
 * 合并上下文载荷。
 * subscription / preferredName 为 null 表示该字段未知（读失败），不是「Free / 空称呼」。
 */
export const AccountContextDataSchema = z.object({
  identity: AccountContextIdentitySchema,
  subscription: AccountContextSubscriptionSchema.nullable(),
  /** 订阅字段错误码；成功为 null */
  subscriptionError: z.string().nullable(),
  preferredName: z.string().nullable(),
  /** 称呼字段错误码；成功为 null */
  preferredNameError: z.string().nullable()
})

export type AccountContextData = z.infer<typeof AccountContextDataSchema>

/** 称呼独立信封载荷。 */
export const PreferredNameSnapshotSchema = z.object({
  preferredName: z.string()
})

export type PreferredNameSnapshot = z.infer<typeof PreferredNameSnapshotSchema>
