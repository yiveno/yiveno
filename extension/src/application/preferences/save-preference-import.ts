/**
 * 保存导入预览：勾选行 → 追加/替换 canonical 亲写；勾选芯片 → portrait_facts。
 * 旧「取消原文 / 多段新建」语义已删除；每 owner 仅一段。
 */

import { ensureCanonicalUserPreference } from '@/application/preferences/ensure-canonical-user-preference'
import { writePreferenceChips } from '@/application/preferences/write-preference-chips'
import {
  USER_PREFERENCE_TEXT_MAX,
  type UserPreferenceRecord
} from '@/core/preferences/user-preference'
import {
  UserPreferenceLimitError,
  userPreferencesRepository
} from '@/infrastructure/indexeddb/user-preferences-repository'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'

export type PreferenceImportMergeMode = 'append' | 'replace' // 追加到现有 / 替换全文

export type SavePreferenceImportInput = {
  ownerId: string
  sourceLabel?: string
  /**
   * 勾选行拼成的文本（可空：仅写芯片，如重新提炼）。
   * 多段 statement 已在调用方用空行拼成一段。
   */
  statementText: string
  /** 文本合并策略；statementText 为空时忽略 */
  mergeMode: PreferenceImportMergeMode
  /** 勾选的芯片文字 */
  chips: readonly string[]
  /** 芯片来源；导入默认 imported，手写重新提炼用 manual */
  chipSourceType?: 'manual' | 'imported'
}

export type SavePreferenceImportResult =
  | {
      ok: true
      savedStatements: number
      savedChips: number
      preferenceId: string | null
      text: string
    }
  | {
      ok: false
      errorCode: 'PREFERENCE_TEXT_TOO_LONG' | 'PREFERENCE_COUNT_EXCEEDED'
    }

/**
 * 将导入/提炼结果写入 canonical 偏好与芯片。
 */
export async function savePreferenceImport(
  input: SavePreferenceImportInput
): Promise<SavePreferenceImportResult> {
  const startedAt = flowStart('Preferences', 'savePreferenceImport', {
    ownerId: input.ownerId,
    mergeMode: input.mergeMode,
    statementLen: input.statementText.length,
    chips: input.chips.length
  })
  try {
    const incoming = input.statementText.trim()
    let canonical = await ensureCanonicalUserPreference(input.ownerId)
    let nextText = canonical?.text ?? ''

    if (incoming) {
      if (input.mergeMode === 'replace' || !nextText) {
        nextText = incoming
      } else {
        nextText = `${nextText}\n\n${incoming}`
      }
      if (nextText.length > USER_PREFERENCE_TEXT_MAX) {
        flowOk('Preferences', 'savePreferenceImport', startedAt, { ok: false })
        return { ok: false, errorCode: 'PREFERENCE_TEXT_TOO_LONG' }
      }

      const nowIso = new Date().toISOString()
      const sourceLabel = input.sourceLabel?.trim()
      if (canonical) {
        const updated: UserPreferenceRecord = {
          ...canonical,
          text: nextText,
          source: 'imported',
          updatedAt: nowIso
        }
        if (sourceLabel) {
          updated.sourceLabel = sourceLabel
        }
        canonical = await userPreferencesRepository.put(updated)
      } else {
        canonical = await userPreferencesRepository.create({
          id: crypto.randomUUID(),
          ownerId: input.ownerId,
          text: nextText,
          source: 'imported',
          ...(sourceLabel ? { sourceLabel } : {}),
          nowIso
        })
      }
    }

    let savedChips = 0
    if (input.chips.length > 0) {
      const result = await writePreferenceChips({
        ownerId: input.ownerId,
        ...(canonical?.id ? { preferenceId: canonical.id } : {}),
        values: input.chips,
        sourceType: input.chipSourceType ?? 'imported'
      })
      savedChips = result.written
    }

    const savedStatements = incoming ? 1 : 0
    flowOk('Preferences', 'savePreferenceImport', startedAt, {
      savedStatements,
      savedChips,
      preferenceId: canonical?.id ?? null
    })
    return {
      ok: true,
      savedStatements,
      savedChips,
      preferenceId: canonical?.id ?? null,
      text: canonical?.text ?? nextText
    }
  } catch (error) {
    if (error instanceof UserPreferenceLimitError) {
      flowOk('Preferences', 'savePreferenceImport', startedAt, {
        ok: false,
        errorCode: error.errorCode
      })
      return { ok: false, errorCode: error.errorCode }
    }
    flowFail('Preferences', 'savePreferenceImport', startedAt, error)
    throw error
  }
}
