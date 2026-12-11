/**
 * 偏好与了解（Personalization）Background 消息契约。
 */

import type { BackgroundMessageScope } from '@/core/messaging/constants'
import type { DeletePortraitUnderstandingMode } from '@/core/preferences/delete-portrait-understanding-mode'
import type { PreferenceImportCandidate } from '@/core/preferences/parse-preference-import'
import type { UserPreferenceRecord } from '@/core/preferences/user-preference'
import type { PortraitFactRecord } from '@/core/portrait/portrait-facts'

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

export type SavePreferenceImportMessage = {
  scope: BackgroundMessageScope
  type: 'SAVE_PREFERENCE_IMPORT'
  payload: {
    /** 勾选行拼成的 canonical 文本（可空：仅写芯片） */
    statementText: string
    /** 追加到现有 / 替换全文 */
    mergeMode: 'append' | 'replace'
    chips: string[]
    sourceLabel?: string
    /** 芯片来源；缺省 imported */
    chipSourceType?: 'manual' | 'imported'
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
  | SavePreferenceImportMessage
  | ExportPersonalizationMessage

export type PreferenceErrorCode =
  | 'PREFERENCE_FAILED'
  | 'PREFERENCE_TEXT_TOO_LONG'
  | 'PREFERENCE_COUNT_EXCEEDED'
  | 'FACT_NOT_FOUND'
  | 'SOURCE_NOT_DELETABLE_HERE'
  | 'PREFERENCE_AI_CONFIRM_REQUIRED'
  | 'PREFERENCE_AI_PARSE_FAILED'
  | 'PREFERENCE_OPTIMIZE_PROVIDER'
  | 'PREFERENCE_OPTIMIZE_SCHEMA'
  | 'PREFERENCE_OPTIMIZE_QUOTA'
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
  { ok: true; mode: DeletePortraitUnderstandingMode } | PreferenceErrorResponse

export type ClearAllPortraitUnderstandingResponse =
  { ok: true; clearedFacts: number } | PreferenceErrorResponse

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
      /** 原文勾选默认值（无候选时为 false） */
      statementsKeepDefault: boolean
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
      statementsKeepDefault: boolean
    }
  | {
      ok: true
      path: 'ai_confirm_required'
      rawText: string
    }
  | PreferenceErrorResponse

export type SavePreferenceImportResponse =
  | {
      ok: true
      savedStatements: number
      savedChips: number
      preferenceId: string | null
      text: string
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
    }
  | PreferenceErrorResponse
