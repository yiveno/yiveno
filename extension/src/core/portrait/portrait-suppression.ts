/**
 * 画像推断抑制：同 value + 同 source type 夜间编译不再入画像。
 */

import { z } from 'zod'

import { ConditionSourceSchema } from '@/core/recall/condition-credibility'
import { normalizePortraitValue } from '@/core/portrait/portrait-facts'

/** 单条抑制规则。 */
export const PortraitSuppressionRuleSchema = z.object({
  /** 归属 owner */
  ownerId: z.string().uuid(),
  /** 规范化后的槽内值 */
  value: z.string().min(1).max(200),
  /** 被抑制的来源类型 */
  sourceType: ConditionSourceSchema,
  /** 记录时间 ISO */
  createdAt: z.string().datetime()
})

export type PortraitSuppressionRule = z.infer<typeof PortraitSuppressionRuleSchema>

/** 规则主键。 */
export function buildPortraitSuppressionKey(
  ownerId: string,
  value: string,
  sourceType: z.infer<typeof ConditionSourceSchema>
): string {
  return `${ownerId}\0${normalizePortraitValue(value)}\0${sourceType}`
}

/** 某条候选是否被抑制。 */
export function isPortraitInferenceSuppressed(
  rules: readonly PortraitSuppressionRule[],
  ownerId: string,
  value: string,
  sourceType: z.infer<typeof ConditionSourceSchema>
): boolean {
  const key = buildPortraitSuppressionKey(ownerId, value, sourceType)
  return rules.some(
    rule => buildPortraitSuppressionKey(rule.ownerId, rule.value, rule.sourceType) === key
  )
}
