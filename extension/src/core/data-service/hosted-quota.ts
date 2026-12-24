/**
 * 托管 AI 配额快照（与 Worker GET /api/ai/hosted/quota 响应对齐）。
 * 信封 data 载荷；动作回填须通过同一校验，字段不全不得猜测。
 */

import { z } from 'zod'
import { HOSTED_QUOTA_TIERS } from '@yiveno/types'

/** 下个 UTC 月界；匿名/试用终身为 null；旧 Worker 可缺。可解析 ISO 即可。 */
const ResetsAtSchema = z
  .union([
    z.null(),
    z.string().refine(value => !Number.isNaN(Date.parse(value)), { message: 'invalid_resets_at' })
  ])
  .optional()

/** 与 Worker `handleHostedQuota` / 动作回填摘要对齐。 */
export const HostedQuotaSnapshotSchema = z
  .object({
    model: z.string().min(1),
    /** free/pro=正式账号；anonymous=匿名账号试用；trial=安装级试用令牌 */
    tier: z.enum(HOSTED_QUOTA_TIERS),
    used: z.number().finite().nonnegative(),
    limit: z.number().finite().nonnegative(),
    remaining: z.number().finite().nonnegative(),
    dailyUsed: z.number().finite().nonnegative(),
    dailyLimit: z.number().finite().nonnegative(),
    dailyRemaining: z.number().finite().nonnegative(),
    monthKey: z.string().min(1),
    resetsAt: ResetsAtSchema,
    /** 匿名/试用 embedding 终身计数（正式档通常缺省） */
    embedUsed: z.number().finite().nonnegative().optional(),
    embedLimit: z.number().finite().nonnegative().optional(),
    embedRemaining: z.number().finite().nonnegative().optional()
  })
  .superRefine((value, ctx) => {
    if ((value.tier === 'anonymous' || value.tier === 'trial') && value.monthKey !== 'lifetime') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'trial_month_key_must_be_lifetime',
        path: ['monthKey']
      })
    }
  })

export type HostedQuotaSnapshotData = z.infer<typeof HostedQuotaSnapshotSchema>

/**
 * 宽松抽取动作响应中的配额摘要（成功嵌套 `quota` 或 429 顶层字段）。
 * 不全 → null（调用方保留旧快照，不得猜 0）。
 */
export function extractHostedQuotaSummary(body: unknown): HostedQuotaSnapshotData | null {
  if (typeof body !== 'object' || body === null) {
    return null
  }
  const record = body as Record<string, unknown>
  const nested =
    typeof record.quota === 'object' && record.quota !== null
      ? (record.quota as Record<string, unknown>)
      : null
  const candidate = {
    model: nested?.model ?? record.model,
    tier: nested?.tier ?? record.tier,
    used: nested?.used ?? record.used,
    limit: nested?.limit ?? record.limit,
    remaining: nested?.remaining ?? record.remaining,
    dailyUsed: nested?.dailyUsed ?? record.dailyUsed,
    dailyLimit: nested?.dailyLimit ?? record.dailyLimit,
    dailyRemaining: nested?.dailyRemaining ?? record.dailyRemaining,
    monthKey: nested?.monthKey ?? record.monthKey,
    resetsAt: nested?.resetsAt ?? record.resetsAt,
    embedUsed: nested?.embedUsed ?? record.embedUsed,
    embedLimit: nested?.embedLimit ?? record.embedLimit,
    embedRemaining: nested?.embedRemaining ?? record.embedRemaining
  }
  const parsed = HostedQuotaSnapshotSchema.safeParse(candidate)
  return parsed.success ? parsed.data : null
}
