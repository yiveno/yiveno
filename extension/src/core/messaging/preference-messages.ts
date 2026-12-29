/**
 * 偏好与了解（Personalization）Background 消息契约。
 */

import { z } from 'zod'

import type { BackgroundMessageScope } from '@/core/messaging/constants'
import type { DeletePortraitUnderstandingMode } from '@/core/preferences/delete-portrait-understanding-mode'
import type { PreferenceImportCandidate } from '@/core/preferences/parse-preference-import'
import type { UserPreferenceRecord } from '@/core/preferences/user-preference'
import type { PortraitFactRecord } from '@/core/portrait/portrait-facts'

/** DELETE_PORTRAIT_UNDERSTANDING.mode 闭集 */
export const DeletePortraitUnderstandingModeSchema = z.enum([
  'soft',
  'commit_tombstone',
  'undo',
  'immediate'
])

/** CREATE_USER_PREFERENCE payload */
export const CreateUserPreferencePayloadSchema = z.object({
  text: z.string(),
  chips: z.array(z.string()).optional()
})

export function parseCreateUserPreferencePayload(
  value: unknown
): z.infer<typeof CreateUserPreferencePayloadSchema> {
  return CreateUserPreferencePayloadSchema.parse(value)
}

/** UPDATE_USER_PREFERENCE payload */
export const UpdateUserPreferencePayloadSchema = z.object({
  id: z.string().min(1),
  text: z.string(),
  chips: z.array(z.string()).optional()
})

export function parseUpdateUserPreferencePayload(
  value: unknown
): z.infer<typeof UpdateUserPreferencePayloadSchema> {
  return UpdateUserPreferencePayloadSchema.parse(value)
}

/** DELETE_USER_PREFERENCE payload */
export const DeleteUserPreferencePayloadSchema = z.object({
  id: z.string().min(1),
  alsoDeleteChips: z.boolean().optional()
})

export function parseDeleteUserPreferencePayload(
  value: unknown
): z.infer<typeof DeleteUserPreferencePayloadSchema> {
  return DeleteUserPreferencePayloadSchema.parse(value)
}

/** DELETE_PORTRAIT_UNDERSTANDING payload（restoreFact 结构由 handler 再校验） */
export const DeletePortraitUnderstandingPayloadSchema = z.object({
  factId: z.string().min(1),
  mode: DeletePortraitUnderstandingModeSchema,
  restoreFact: z.unknown().optional()
})

export function parseDeletePortraitUnderstandingPayload(
  value: unknown
): z.infer<typeof DeletePortraitUnderstandingPayloadSchema> {
  return DeletePortraitUnderstandingPayloadSchema.parse(value)
}

/** PARSE_PREFERENCE_IMPORT payload */
export const ParsePreferenceImportPayloadSchema = z.object({
  text: z.string(),
  confirmAi: z.boolean().optional(),
  localOnly: z.boolean().optional(),
  locale: z.enum(['en', 'zh_CN']).optional()
})

export function parseParsePreferenceImportPayload(
  value: unknown
): z.infer<typeof ParsePreferenceImportPayloadSchema> {
  return ParsePreferenceImportPayloadSchema.parse(value)
}

/** OPTIMIZE_PREFERENCE_TEXT payload */
export const OptimizePreferenceTextPayloadSchema = z.object({
  text: z.string(),
  confirmAi: z.literal(true),
  locale: z.enum(['en', 'zh_CN']).optional()
})

export function parseOptimizePreferenceTextPayload(
  value: unknown
): z.infer<typeof OptimizePreferenceTextPayloadSchema> {
  return OptimizePreferenceTextPayloadSchema.parse(value)
}

/** EXPORT_PERSONALIZATION 可选 payload */
export const ExportPersonalizationPayloadSchema = z
  .object({
    includeBehaviorSummaries: z.boolean().optional()
  })
  .optional()

export function parseExportPersonalizationPayload(
  value: unknown
): z.infer<typeof ExportPersonalizationPayloadSchema> {
  return ExportPersonalizationPayloadSchema.parse(value)
}

export type ListUserPreferencesMessage = {
  scope: BackgroundMessageScope
  type: 'LIST_USER_PREFERENCES'
}

export type CreateUserPreferenceMessage = {
  scope: BackgroundMessageScope
  type: 'CREATE_USER_PREFERENCE'
  payload: {
    text: string
    chips?: string[]
  }
}

export type UpdateUserPreferenceMessage = {
  scope: BackgroundMessageScope
  type: 'UPDATE_USER_PREFERENCE'
  payload: {
    id: string
    text: string
    /** 可选：保存后写入/更新芯片（重新提炼；不删旧芯片） */
    chips?: string[]
  }
}

export type DeleteUserPreferenceMessage = {
  scope: BackgroundMessageScope
  type: 'DELETE_USER_PREFERENCE'
  payload: {
    id: string
    alsoDeleteChips?: boolean
  }
}

export type ListPortraitUnderstandingMessage = {
  scope: BackgroundMessageScope
  type: 'LIST_PORTRAIT_UNDERSTANDING'
}

export type DeletePortraitUnderstandingMessage = {
  scope: BackgroundMessageScope
  type: 'DELETE_PORTRAIT_UNDERSTANDING'
  payload: {
    factId: string
    mode: DeletePortraitUnderstandingMode
    /** undo 时必填：soft 返回的事实快照 */
    restoreFact?: PortraitFactRecord
  }
}

export type ClearAllPortraitUnderstandingMessage = {
  scope: BackgroundMessageScope
  type: 'CLEAR_ALL_PORTRAIT_UNDERSTANDING'
}

export type ParsePreferenceImportMessage = {
  scope: BackgroundMessageScope
  type: 'PARSE_PREFERENCE_IMPORT'
  payload: {
    text: string
    /** 自由文本路：用户已确认消耗 1 次 AI 配额 */
    confirmAi?: boolean
    /**
     * 批 A0：仅本机模板解析；非模板不调 AI、不扣配额。
     * 自动提炼路径须 true。
     */
    localOnly?: boolean
    locale?: 'en' | 'zh_CN'
  }
}

export type OptimizePreferenceTextMessage = {
  scope: BackgroundMessageScope
  type: 'OPTIMIZE_PREFERENCE_TEXT'
  payload: {
    text: string
    /** 用户已确认消耗 1 次 AI 配额 */
    confirmAi: true
    locale?: 'en' | 'zh_CN'
  }
}

export type ExportPersonalizationMessage = {
  scope: BackgroundMessageScope
  type: 'EXPORT_PERSONALIZATION'
  payload?: {
    /** 勾选后附带域名级行为汇总 */
    includeBehaviorSummaries?: boolean
  }
}

export type PreferenceBackgroundMessage =
  | ListUserPreferencesMessage
  | CreateUserPreferenceMessage
  | UpdateUserPreferenceMessage
  | DeleteUserPreferenceMessage
  | ListPortraitUnderstandingMessage
  | DeletePortraitUnderstandingMessage
  | ClearAllPortraitUnderstandingMessage
  | ParsePreferenceImportMessage
  | OptimizePreferenceTextMessage
  | ExportPersonalizationMessage

export type PreferenceErrorCode =
  | 'PREFERENCE_FAILED'
  | 'PREFERENCE_TEXT_TOO_LONG'
  | 'PREFERENCE_COUNT_EXCEEDED'
  | 'FACT_NOT_FOUND'
  | 'TOMBSTONE_NOT_PENDING'
  | 'PREFERENCE_AI_CONFIRM_REQUIRED'
  | 'PREFERENCE_AI_PARSE_FAILED'
  | 'PREFERENCE_AI_OFF'
  | 'PREFERENCE_OPTIMIZE_PROVIDER'
  | 'PREFERENCE_OPTIMIZE_SCHEMA'
  | 'PREFERENCE_OPTIMIZE_QUOTA'
  | 'PREFERENCE_OPTIMIZE_INPUT_TOO_LONG'
  | 'PREFERENCE_OPTIMIZE_FAILED'

export type PreferenceErrorResponse = {
  ok: false
  errorCode: PreferenceErrorCode
  error?: string
  hint?: 'behavior' | 'inference' | 'note'
}

export type ListUserPreferencesResponse =
  { ok: true; preferences: UserPreferenceRecord[] } | PreferenceErrorResponse

export type CreateUserPreferenceResponse =
  { ok: true; preference: UserPreferenceRecord; chipsWritten: number } | PreferenceErrorResponse

export type UpdateUserPreferenceResponse =
  { ok: true; preference: UserPreferenceRecord; chipsWritten: number } | PreferenceErrorResponse

export type DeleteUserPreferenceResponse =
  { ok: true; deleted: boolean; chipsRemoved: number } | PreferenceErrorResponse

export type ListPortraitUnderstandingResponse =
  | {
      ok: true
      facts: PortraitFactRecord[]
      noteCount: number
    }
  | PreferenceErrorResponse

export type DeletePortraitUnderstandingResponse =
  | {
      ok: true
      mode: DeletePortraitUnderstandingMode
      /** soft 时回传快照供撤销 */
      restoreFact?: PortraitFactRecord
    }
  | PreferenceErrorResponse

export type ClearAllPortraitUnderstandingResponse =
  { ok: true; clearedFacts: number; tombstonesWritten?: number } | PreferenceErrorResponse

export type ParsePreferenceImportResponse =
  | {
      ok: true
      path: 'template'
      candidates: PreferenceImportCandidate[]
      unrecognized: string[]
      statementTexts: string[]
    }
  | {
      ok: true
      path: 'ai'
      candidates: PreferenceImportCandidate[]
      unrecognized: string[]
      statementTexts: string[]
      /** AI 成功且已记 1 次配额 */
      quotaCharged: true
    }
  | {
      ok: true
      /** AI 失败回退整段亲写；勿宣称「已用 AI 解析」 */
      path: 'ai_fallback'
      candidates: PreferenceImportCandidate[]
      unrecognized: string[]
      statementTexts: string[]
      /** 是否已记配额（provider/网络失败通常 false；偶发 schema 失败可能 true） */
      quotaCharged: boolean
    }
  | {
      ok: true
      path: 'ai_confirm_required'
      rawText: string
    }
  | {
      ok: true
      /** 本机-only：非模板跳过，不调 AI、不扣配额 */
      path: 'local_skip'
      candidates: []
      unrecognized: []
      statementTexts: []
      quotaCharged: false
    }
  | PreferenceErrorResponse

export type OptimizePreferenceTextResponse =
  | {
      ok: true
      optimizedText: string
      /** 成功路径已记 1 次配额 */
      quotaCharged: true
    }
  | PreferenceErrorResponse

export type ExportPersonalizationResponse =
  | {
      ok: true
      ownerId: string
      markdown: string
      envelope: unknown
      /** 敏感块条目；非空时 UI 须在下载前明示 */
      sensitiveItems: string[]
    }
  | PreferenceErrorResponse
