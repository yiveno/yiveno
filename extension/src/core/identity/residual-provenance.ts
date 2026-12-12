import { z } from 'zod'

/** chrome.storage.local：残留桶来源（换号 / 匿名失效）。 */
export const RESIDUAL_PROVENANCE_STORAGE_KEY = 'yiveno:residual_provenance' as const

/** chrome.storage.local：同账号退出回迁标记（重登自动恢复）。 */
export const SIGNOUT_REMAP_MARKER_STORAGE_KEY = 'yiveno:signout_remap_marker' as const

/**
 * 残留桶 origin。
 * C2：生产不再写入 `anonymous`；读到存量 `anonymous` 时按 local 待遇（见 login-migration）。
 * localProfile 不入表（盘点时恒视为 local）。
 */
export const ResidualProvenanceOriginSchema = z.enum([
  'anonymous', // 存量：旧匿名 device 桶（只读；新写入禁止）
  'account' // 正式账号留下的桶
])

export type ResidualProvenanceOrigin = z.infer<typeof ResidualProvenanceOriginSchema>

export const ResidualProvenanceEntrySchema = z.object({
  origin: ResidualProvenanceOriginSchema,
  /** 首次记录 ISO 时间 */
  since: z.string().datetime()
})

/** ownerId → 来源记录 */
export const ResidualProvenanceMapSchema = z.record(z.string(), ResidualProvenanceEntrySchema)

export type ResidualProvenanceMap = z.infer<typeof ResidualProvenanceMapSchema>

export const SignOutRemapMarkerSchema = z.object({
  /** 被回迁到 localProfile 的账号 */
  accountId: z.string().min(1),
  /** 回迁完成时间 ISO */
  remappedAt: z.string().datetime()
})

export type SignOutRemapMarker = z.infer<typeof SignOutRemapMarkerSchema>
