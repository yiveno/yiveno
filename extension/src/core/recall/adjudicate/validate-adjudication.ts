/**
 * 裁决响应 schema 校验：结构 + 候选 id 集合必须与输入完全一致。
 * 失败 → 调用方 fail-open，不重试补问。
 */

import type {
  LlmAdjudicateJudgment,
  LlmAdjudicateSeatValidated,
  LlmAdjudicateValidated,
  LlmAdjudicateVerdict,
  LlmFitRerankVerdict
} from '@/core/recall/adjudicate/llm-adjudicate-types'
import { parseJsonObjectFromLlmText } from '@/core/recall/understand/extract-llm-json'

const VERDICTS = new Set<LlmAdjudicateVerdict>(['found', 'weak_only', 'none'])
const JUDGMENTS = new Set<LlmAdjudicateJudgment>(['strong', 'weak', 'unrelated'])
const FIT_VERDICTS = new Set<LlmFitRerankVerdict>(['has_fit', 'all_conflict', 'uncertain_only'])

export type ValidateAdjudicationResult =
  { ok: true; value: LlmAdjudicateValidated } | { ok: false; error: string }

export type ValidateFitRerankResult =
  | { ok: true; value: Extract<LlmAdjudicateSeatValidated, { mode: 'fit' }> }
  | { ok: false; error: string }

/**
 * 校验模型 JSON；expectedIds 为裁决输入候选 id 全集。
 */
export function validateAdjudication(
  parsed: unknown,
  expectedIds: readonly string[]
): ValidateAdjudicationResult {
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'not_object' }
  }
  const obj = parsed as Record<string, unknown>
  const verdictRaw = obj.verdict
  if (typeof verdictRaw !== 'string' || !VERDICTS.has(verdictRaw as LlmAdjudicateVerdict)) {
    return { ok: false, error: 'bad_verdict' }
  }
  const verdict = verdictRaw as LlmAdjudicateVerdict
  if (!Array.isArray(obj.candidates)) {
    return { ok: false, error: 'candidates_not_array' }
  }
  if (obj.candidates.length !== expectedIds.length) {
    return { ok: false, error: 'candidates_length_mismatch' }
  }

  const rows: LlmAdjudicateValidated['candidates'] = []
  const seen = new Set<string>()
  for (const row of obj.candidates) {
    if (!row || typeof row !== 'object') {
      return { ok: false, error: 'candidate_not_object' }
    }
    const r = row as Record<string, unknown>
    if (typeof r.id !== 'string' || !r.id) {
      return { ok: false, error: 'candidate_bad_id' }
    }
    if (seen.has(r.id)) {
      return { ok: false, error: 'candidate_duplicate_id' }
    }
    seen.add(r.id)
    if (typeof r.judgment !== 'string' || !JUDGMENTS.has(r.judgment as LlmAdjudicateJudgment)) {
      return { ok: false, error: 'candidate_bad_judgment' }
    }
    if (typeof r.reason !== 'string' || !r.reason.trim()) {
      return { ok: false, error: 'candidate_bad_reason' }
    }
    rows.push({
      id: r.id,
      judgment: r.judgment as LlmAdjudicateJudgment,
      reason: r.reason.trim().slice(0, 240)
    })
  }

  const expected = new Set(expectedIds)
  if (seen.size !== expected.size) {
    return { ok: false, error: 'id_set_size_mismatch' }
  }
  for (const id of expected) {
    if (!seen.has(id)) {
      return { ok: false, error: `missing_id:${id}` }
    }
  }
  for (const id of seen) {
    if (!expected.has(id)) {
      return { ok: false, error: `extra_id:${id}` }
    }
  }

  const hasStrong = rows.some(r => r.judgment === 'strong')
  const hasWeak = rows.some(r => r.judgment === 'weak')
  let expectedVerdict: LlmAdjudicateVerdict = 'none'
  if (hasStrong) {
    expectedVerdict = 'found'
  } else if (hasWeak) {
    expectedVerdict = 'weak_only'
  }
  const verdictConsistent = verdict === expectedVerdict

  return {
    ok: true,
    value: {
      mode: 'topic',
      verdict,
      candidates: rows,
      verdictConsistent
    }
  }
}

/**
 * 校验契合有序重排 JSON：orderedIds 须与输入候选 id 全集一致（可排序）。
 */
export function validateFitRerank(
  parsed: unknown,
  expectedIds: readonly string[]
): ValidateFitRerankResult {
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'not_object' }
  }
  const obj = parsed as Record<string, unknown>
  const fitVerdictRaw = obj.fitVerdict
  if (
    typeof fitVerdictRaw !== 'string' ||
    !FIT_VERDICTS.has(fitVerdictRaw as LlmFitRerankVerdict)
  ) {
    return { ok: false, error: 'bad_fit_verdict' }
  }
  if (!Array.isArray(obj.orderedIds)) {
    return { ok: false, error: 'ordered_ids_not_array' }
  }
  if (obj.orderedIds.length !== expectedIds.length) {
    return { ok: false, error: 'ordered_ids_length_mismatch' }
  }

  const orderedIds: string[] = []
  const seen = new Set<string>()
  for (const id of obj.orderedIds) {
    if (typeof id !== 'string' || !id) {
      return { ok: false, error: 'ordered_id_bad' }
    }
    if (seen.has(id)) {
      return { ok: false, error: 'ordered_id_duplicate' }
    }
    seen.add(id)
    orderedIds.push(id)
  }

  const expected = new Set(expectedIds)
  if (seen.size !== expected.size) {
    return { ok: false, error: 'id_set_size_mismatch' }
  }
  for (const id of expected) {
    if (!seen.has(id)) {
      return { ok: false, error: `missing_id:${id}` }
    }
  }
  for (const id of seen) {
    if (!expected.has(id)) {
      return { ok: false, error: `extra_id:${id}` }
    }
  }

  const evidence: Extract<LlmAdjudicateSeatValidated, { mode: 'fit' }>['evidence'] = []
  if (Array.isArray(obj.evidence)) {
    for (const row of obj.evidence) {
      if (!row || typeof row !== 'object') {
        continue
      }
      const r = row as Record<string, unknown>
      if (typeof r.id !== 'string' || !r.id || !expected.has(r.id)) {
        continue
      }
      if (typeof r.reason !== 'string' || !r.reason.trim()) {
        continue
      }
      evidence.push({ id: r.id, reason: r.reason.trim().slice(0, 240) })
    }
  }

  return {
    ok: true,
    value: {
      mode: 'fit',
      orderedIds,
      fitVerdict: fitVerdictRaw as LlmFitRerankVerdict,
      evidence
    }
  }
}

/** 从模型原文提取并校验；失败返回 error 字符串。 */
export function parseAndValidateAdjudicationText(
  text: string,
  expectedIds: readonly string[]
): ValidateAdjudicationResult {
  try {
    const parsed = parseJsonObjectFromLlmText(text)
    return validateAdjudication(parsed, expectedIds)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { ok: false, error: message || 'json_parse_failed' }
  }
}

/** 从模型原文提取并校验契合重排。 */
export function parseAndValidateFitRerankText(
  text: string,
  expectedIds: readonly string[]
): ValidateFitRerankResult {
  try {
    const parsed = parseJsonObjectFromLlmText(text)
    return validateFitRerank(parsed, expectedIds)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { ok: false, error: message || 'json_parse_failed' }
  }
}
