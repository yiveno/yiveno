/**
 * 亲写偏好说明（user_preferences）：按 owner 分桶。
 * 原文永不进 Recall 排序 / 回响 / 线索理解 prompt。
 * 云同步（ADR-033）：可选 deletedAt 墓碑；存活 text 非空、墓碑 text 可空。
 */

import { z } from 'zod'

/**
 * 单段 / canonical 原文上限（字符）。
 * 宽限以容纳旧多段空行拼接全文；禁止迁移静默截断。
 */
export const USER_PREFERENCE_TEXT_MAX = 20000 as const
/**
 * 每 owner 段数上限。
 * 产品面已收敛为每 owner 一段 canonical；保留 1 作硬门禁（迁移后不得再多段）。
 */
export const USER_PREFERENCE_COUNT_MAX = 1 as const
/** 画像芯片 value 上限（剥控制字符后）。 */
export const PREFERENCE_CHIP_VALUE_MAX = 80 as const

/** 亲写段来源。 */
export const UserPreferenceSourceSchema = z.enum([
  'manual', // 用户手写
  'imported' // 从常用 AI 导入保存
])

export type UserPreferenceSource = z.infer<typeof UserPreferenceSourceSchema>

/** 亲写偏好段行（含可选墓碑）。 */
export const UserPreferenceRecordSchema = z
  .object({
    /** 主键（uuid） */
    id: z.string().uuid(),
    /** 账号归属 */
    ownerId: z.string().uuid(),
    /** 段种类（本批仅 statement） */
    kind: z.literal('statement'),
    /** 原文；存活须非空，墓碑可空 */
    text: z.string().max(USER_PREFERENCE_TEXT_MAX),
    /** 写入来源 */
    source: UserPreferenceSourceSchema,
    /** 来源签（如 ChatGPT / Claude；可空） */
    sourceLabel: z.string().min(1).max(80).optional(),
    /** 创建时间 ISO */
    createdAt: z.string().datetime(),
    /** 最近更新 ISO */
    updatedAt: z.string().datetime(),
    /** 软删墓碑时间；非空 = 已删（同步 LWW 仍可见） */
    deletedAt: z.string().datetime().optional()
  })
  .refine(
    row => {
      if (row.deletedAt != null) return true
      return row.text.trim().length > 0
    },
    { message: 'preference_text_required_when_alive', path: ['text'] }
  )

export type UserPreferenceRecord = z.infer<typeof UserPreferenceRecordSchema>

/** 是否为墓碑行。 */
export function isUserPreferenceTombstone(row: UserPreferenceRecord): boolean {
  return row.deletedAt != null
}

/** 超限错误码（UI 诚实提示；禁止静默截断）。 */
export type UserPreferenceLimitErrorCode =
  | 'PREFERENCE_TEXT_TOO_LONG' // canonical 超 USER_PREFERENCE_TEXT_MAX
  | 'PREFERENCE_COUNT_EXCEEDED' // 已有 canonical 段（应走更新/合并，勿再建）

/**
 * 剥控制字符并限长芯片 value。
 * 空串 → null（不可写入画像）。
 */
export function sanitizePreferenceChipValue(raw: string): string | null {
  const stripped = raw.replace(/[\u0000-\u001F\u007F]/g, '').trim()
  if (!stripped) {
    return null
  }
  return stripped.slice(0, PREFERENCE_CHIP_VALUE_MAX)
}
