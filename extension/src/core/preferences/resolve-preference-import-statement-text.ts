/**
 * 导入确认：由预览态算出将写入 canonical 的正文。
 * 消费 statementsKeepDefault：无候选且 keep=false → 空串（默认不存 AI statements）。
 */

import {
  buildPreferenceImportStatementTexts,
  joinPreferenceStatementTexts,
  type PreferenceImportCandidate
} from '@/core/preferences/parse-preference-import'

export type ResolvePreferenceImportStatementTextInput = {
  candidates: readonly PreferenceImportCandidate[]
  /** AI/回退路无候选时的原文段预览 */
  previewStatements: readonly string[]
  /**
   * 是否把 previewStatements 写入 canonical。
   * 有候选时忽略（改由候选勾选 gated 拼回）。
   */
  statementsKeep: boolean
}

/**
 * 算出导入确认写入的 canonical 文本（可空 = 本次不改正文）。
 */
export function resolvePreferenceImportStatementText(
  input: ResolvePreferenceImportStatementTextInput
): string {
  if (input.candidates.length > 0) {
    return joinPreferenceStatementTexts(buildPreferenceImportStatementTexts(input.candidates))
  }
  if (!input.statementsKeep) {
    return ''
  }
  return joinPreferenceStatementTexts(input.previewStatements)
}
