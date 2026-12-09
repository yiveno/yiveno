/**
 * 保存导入预览：勾选原文段 → 亲写；勾选芯片 → portrait_facts。
 * 取消原文时芯片仍可落库（imported:standalone，无段引用）。
 */

import { writePreferenceChips } from '@/application/preferences/write-preference-chips'
import {
  USER_PREFERENCE_COUNT_MAX,
  USER_PREFERENCE_TEXT_MAX,
  type UserPreferenceRecord
} from '@/core/preferences/user-preference'
import {
  UserPreferenceLimitError,
  userPreferencesRepository
} from '@/infrastructure/indexeddb/user-preferences-repository'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'

export type SavePreferenceImportInput = {
  ownerId: string
  sourceLabel?: string
  /** 勾选的原文段 */
  statements: readonly string[]
  /** 勾选的芯片文字 */
  chips: readonly string[]
}

export type SavePreferenceImportResult =
  | {
      ok: true
      savedStatements: number
      savedChips: number
      preferenceIds: string[]
    }
  | {
      ok: false
      errorCode: 'PREFERENCE_TEXT_TOO_LONG' | 'PREFERENCE_COUNT_EXCEEDED'
    }

export async function savePreferenceImport(
  input: SavePreferenceImportInput
): Promise<SavePreferenceImportResult> {
  const startedAt = flowStart('Preferences', 'savePreferenceImport', {
    ownerId: input.ownerId,
    statements: input.statements.length,
    chips: input.chips.length
  })
  try {
    for (const text of input.statements) {
      if (text.trim().length > USER_PREFERENCE_TEXT_MAX) {
        flowOk('Preferences', 'savePreferenceImport', startedAt, { ok: false })
        return { ok: false, errorCode: 'PREFERENCE_TEXT_TOO_LONG' }
      }
    }
    const existing = await userPreferencesRepository.countByOwner(input.ownerId)
    if (existing + input.statements.length > USER_PREFERENCE_COUNT_MAX) {
      flowOk('Preferences', 'savePreferenceImport', startedAt, { ok: false })
      return { ok: false, errorCode: 'PREFERENCE_COUNT_EXCEEDED' }
    }

    const preferenceIds: string[] = []
    const created: UserPreferenceRecord[] = []
    for (const text of input.statements) {
      const trimmed = text.trim()
      if (!trimmed) {
        continue
      }
      const id = crypto.randomUUID()
      const row = await userPreferencesRepository.create({
        id,
        ownerId: input.ownerId,
        text: trimmed,
        source: 'imported',
        ...(input.sourceLabel ? { sourceLabel: input.sourceLabel } : {})
      })
      created.push(row)
      preferenceIds.push(row.id)
    }

    let savedChips = 0
    if (input.chips.length > 0) {
      // 有亲写段则挂首段；仅芯片时用 imported:standalone（取消原文不得静默丢芯片）
      const result = await writePreferenceChips({
        ownerId: input.ownerId,
        ...(preferenceIds[0] ? { preferenceId: preferenceIds[0] } : {}),
        values: input.chips,
        sourceType: 'imported'
      })
      savedChips = result.written
    }

    flowOk('Preferences', 'savePreferenceImport', startedAt, {
      savedStatements: created.length,
      savedChips
    })
    return {
      ok: true,
      savedStatements: created.length,
      savedChips,
      preferenceIds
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
