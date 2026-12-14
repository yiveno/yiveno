/**
 * fit-context 探针响应 schema（parse + rank）。
 * 失败记降级，不重试补问。
 */

const TIME_LABELS = new Set([
  'today',
  'yesterday',
  'day_before_yesterday',
  'last_week',
  'recent',
  'a_while_ago',
  'last_month',
  'few_months_ago',
  'long_ago'
])

const OBJECT_TYPES = new Set([
  'poem',
  'article',
  'song',
  'video',
  'code',
  'command',
  'page',
  'password',
  'quote',
  'bookmark'
])

const FIT_VERDICTS = new Set(['has_fit', 'all_conflict', 'uncertain_only'])

/**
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
 * @param {unknown} v
 * @returns {string[]}
 */
function asStringArray(v) {
  if (v == null) return []
  if (!Array.isArray(v)) return []
  return v
    .filter(x => typeof x === 'string')
    .map(x => x.trim())
    .filter(Boolean)
}

/**
 * @param {unknown} parsed
 * @returns {{
 *   ok: true,
 *   value: {
 *     timeLabel: string|null,
 *     objectTypes: string[],
 *     contentTerms: string[],
 *     fitContext: string[],
 *     softAvoidContext: string[],
 *     intent: string
 *   }
 * } | { ok: false, error: string }}
 */
export function validateFitParse(parsed) {
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'not_object' }
  }
  const obj = /** @type {Record<string, unknown>} */ (parsed)
  let timeLabel = null
  if (obj.timeLabel === null || obj.timeLabel === undefined) {
    timeLabel = null
  } else if (typeof obj.timeLabel === 'string' && TIME_LABELS.has(obj.timeLabel)) {
    timeLabel = obj.timeLabel
  } else {
    return { ok: false, error: 'bad_timeLabel' }
  }

  const objectTypes = asStringArray(obj.objectTypes).filter(t => OBJECT_TYPES.has(t))
  const contentTerms = asStringArray(obj.contentTerms).map(t => t.toLowerCase())
  const fitContext = asStringArray(obj.fitContext)
  const softAvoidContext = asStringArray(obj.softAvoidContext)
  const intent = typeof obj.intent === 'string' && obj.intent.trim() ? obj.intent.trim() : 'recall'

  return {
    ok: true,
    value: {
      timeLabel,
      objectTypes,
      contentTerms,
      fitContext,
      softAvoidContext,
      intent
    }
  }
}

/**
 * @param {unknown} parsed
 * @param {string[]} expectedIds
 */
export function validateFitRank(parsed, expectedIds) {
  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'not_object' }
  }
  const obj = /** @type {Record<string, unknown>} */ (parsed)
  if (typeof obj.fitVerdict !== 'string' || !FIT_VERDICTS.has(obj.fitVerdict)) {
    return { ok: false, error: 'bad_fitVerdict' }
  }
  if (!Array.isArray(obj.orderedIds)) {
    return { ok: false, error: 'orderedIds_not_array' }
  }
  const orderedIds = obj.orderedIds.filter(x => typeof x === 'string')
  if (orderedIds.length !== expectedIds.length) {
    return { ok: false, error: 'orderedIds_length_mismatch' }
  }
  const seen = new Set()
  for (const id of orderedIds) {
    if (seen.has(id)) return { ok: false, error: 'orderedIds_duplicate' }
    seen.add(id)
  }
  const expected = new Set(expectedIds)
  if (seen.size !== expected.size) return { ok: false, error: 'id_set_size_mismatch' }
  for (const id of expected) {
    if (!seen.has(id)) return { ok: false, error: `missing_id:${id}` }
  }

  /** @type {{ id: string, reason: string }[]} */
  const evidence = []
  if (Array.isArray(obj.evidence)) {
    for (const row of obj.evidence) {
      if (!row || typeof row !== 'object') continue
      const r = /** @type {Record<string, unknown>} */ (row)
      if (typeof r.id !== 'string' || typeof r.reason !== 'string') continue
      evidence.push({ id: r.id, reason: r.reason.trim().slice(0, 240) })
    }
  }

  return {
    ok: true,
    value: {
      fitVerdict: /** @type {'has_fit'|'all_conflict'|'uncertain_only'} */ (obj.fitVerdict),
      orderedIds,
      evidence
    }
  }
}

export { TIME_LABELS, OBJECT_TYPES, FIT_VERDICTS }
