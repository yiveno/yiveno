/**
 * 裁决响应 schema 校验：结构 + 候选 id 集合必须与输入完全一致。
 * 失败记降级样本，不重试补问。
 */

const VERDICTS = new Set(['found', 'weak_only', 'none'])
const JUDGMENTS = new Set(['strong', 'weak', 'unrelated'])

/**
 * 从模型文本提取首个 JSON 对象（允许偶发围栏）。
 * @param {string} text
 */
export function extractJsonObject(text) {
  const trimmed = String(text ?? '').trim()
  if (!trimmed) throw new Error('empty_response')
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/)
  const raw = fence ? fence[1].trim() : trimmed
  const start = raw.indexOf('{')
  if (start < 0) throw new Error('json_missing')
  let depth = 0
  let inStr = false
  let esc = false
  for (let i = start; i < raw.length; i++) {
    const ch = raw[i]
    if (inStr) {
      if (esc) esc = false
      else if (ch === '\\') esc = true
      else if (ch === '"') inStr = false
      continue
    }
    if (ch === '"') {
      inStr = true
      continue
    }
    if (ch === '{') depth += 1
    else if (ch === '}') {
      depth -= 1
      if (depth === 0) {
        return JSON.parse(raw.slice(start, i + 1))
      }
    }
  }
  throw new Error('json_truncated')
}

/**
 * @param {unknown} parsed
 * @param {string[]} expectedIds
 * @returns {{
 *   ok: true,
 *   value: {
 *     verdict: 'found'|'weak_only'|'none',
 *     candidates: { id: string, judgment: 'strong'|'weak'|'unrelated', reason: string }[],
 *     verdictConsistent: boolean
 *   }
 * } | { ok: false, error: string }}
 */
export function validateAdjudication(parsed, expectedIds) {
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'not_object' }
  }
  const obj = /** @type {Record<string, unknown>} */ (parsed)
  const verdict = obj.verdict
  if (typeof verdict !== 'string' || !VERDICTS.has(verdict)) {
    return { ok: false, error: 'bad_verdict' }
  }
  if (!Array.isArray(obj.candidates)) {
    return { ok: false, error: 'candidates_not_array' }
  }
  if (obj.candidates.length !== expectedIds.length) {
    return { ok: false, error: 'candidates_length_mismatch' }
  }

  /** @type {{ id: string, judgment: 'strong'|'weak'|'unrelated', reason: string }[]} */
  const rows = []
  const seen = new Set()
  for (const row of obj.candidates) {
    if (!row || typeof row !== 'object') {
      return { ok: false, error: 'candidate_not_object' }
    }
    const r = /** @type {Record<string, unknown>} */ (row)
    if (typeof r.id !== 'string' || !r.id) {
      return { ok: false, error: 'candidate_bad_id' }
    }
    if (seen.has(r.id)) {
      return { ok: false, error: 'candidate_duplicate_id' }
    }
    seen.add(r.id)
    if (typeof r.judgment !== 'string' || !JUDGMENTS.has(r.judgment)) {
      return { ok: false, error: 'candidate_bad_judgment' }
    }
    if (typeof r.reason !== 'string' || !r.reason.trim()) {
      return { ok: false, error: 'candidate_bad_reason' }
    }
    rows.push({
      id: r.id,
      judgment: /** @type {'strong'|'weak'|'unrelated'} */ (r.judgment),
      reason: r.reason.trim().slice(0, 240)
    })
  }

  const expected = new Set(expectedIds)
  if (seen.size !== expected.size) {
    return { ok: false, error: 'id_set_size_mismatch' }
  }
  for (const id of expected) {
    if (!seen.has(id)) return { ok: false, error: `missing_id:${id}` }
  }
  for (const id of seen) {
    if (!expected.has(id)) return { ok: false, error: `extra_id:${id}` }
  }

  // 与声明规则一致性：轻度校正不强制；仅记录 mismatch 供诊断
  const hasStrong = rows.some(r => r.judgment === 'strong')
  const hasWeak = rows.some(r => r.judgment === 'weak')
  let expectedVerdict = 'none'
  if (hasStrong) expectedVerdict = 'found'
  else if (hasWeak) expectedVerdict = 'weak_only'
  const verdictConsistent = verdict === expectedVerdict

  return {
    ok: true,
    value: {
      verdict: /** @type {'found'|'weak_only'|'none'} */ (verdict),
      candidates: rows,
      verdictConsistent
    }
  }
}

export { VERDICTS, JUDGMENTS }
