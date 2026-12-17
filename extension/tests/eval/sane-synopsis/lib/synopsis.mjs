/**
 * 规则生成 synopsis（零 LM）：类型 / 域名 / 日期 / 标题 / 附注 / 查询感知摘录。
 * 不给原生分与 RRF 序。
 */

/**
 * @param {string} clue
 * @param {string} excerpt
 * @param {number} [maxChars]
 */
export function queryAwareExcerpt(clue, excerpt, maxChars = 120) {
  const text = String(excerpt || '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!text) return ''
  const sentences = splitSentences(text)
  const tokens = tokenizeClue(clue)
  if (tokens.length === 0 || sentences.length === 0) {
    return clip(sentences[0] ?? text, maxChars)
  }
  let best = sentences[0]
  let bestScore = -1
  for (const sentence of sentences) {
    const lower = sentence.toLowerCase()
    let score = 0
    for (const tok of tokens) {
      if (lower.includes(tok)) score += 1
    }
    if (score > bestScore) {
      bestScore = score
      best = sentence
    }
  }
  return clip(best, maxChars)
}

/**
 * @param {{
 *   type: string,
 *   domain: string,
 *   date: string,
 *   title: string,
 *   note: string,
 *   excerpt: string
 * }} cand
 * @param {string} clue
 * @param {number} shortIdx 1-based 短序号
 */
export function formatSynopsisLine(cand, clue, shortIdx) {
  const excerpt = queryAwareExcerpt(clue, cand.excerpt, 120)
  const note = cand.note?.trim() ? cand.note.trim() : ''
  const parts = [
    `[${shortIdx}]`,
    `type=${cand.type}`,
    `domain=${cand.domain || '-'}`,
    `date=${cand.date || '-'}`,
    `title=${clip(cand.title || '', 160)}`
  ]
  if (note) parts.push(`note=${clip(note, 120)}`)
  parts.push(`excerpt=${excerpt || '-'}`)
  return parts.join(' | ')
}

/**
 * @param {string} clue
 * @param {Array<any>} candidates 并集原序
 */
export function buildSynopsisPrompt(clue, candidates) {
  /** @type {Record<string, string>} shortIdx → real id */
  const idMap = {}
  /** @type {Record<string, string>} real id → shortIdx */
  const reverseMap = {}
  const lines = candidates.map((c, i) => {
    const shortIdx = String(i + 1)
    idMap[shortIdx] = c.id
    reverseMap[c.id] = shortIdx
    return formatSynopsisLine(c, clue, i + 1)
  })

  const system = [
    'You are a retrieval reranker for a personal saved-items vault.',
    'Given a user clue and a numbered candidate list (metadata + short excerpts),',
    'select an ordered top-5 of the most relevant candidates, or abstain.',
    'Output STRICT JSON only with this schema:',
    '{"top":[1,2,3,4,5]} or {"top":"none"}',
    'Rules:',
    '- Use only the provided candidate numbers.',
    '- Prefer items whose title/note/excerpt match the clue intent.',
    '- If nothing is plausibly relevant, return {"top":"none"}.',
    '- Do not invent numbers. Do not include scores or explanations.'
  ].join('\n')

  const user = [`Clue: ${clue}`, '', 'Candidates:', ...lines, '', 'Return JSON now.'].join('\n')

  return {
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user }
    ],
    idMap,
    reverseMap,
    candidateCount: candidates.length
  }
}

/**
 * 解析 LM JSON：有序 top-5 短序号或 none。
 * @param {string} text
 * @param {Record<string, string>} idMap
 * @returns {{
 *   ok: boolean,
 *   abstain: boolean,
 *   shortIds: string[],
 *   realIds: string[],
 *   parseError?: string,
 *   rawPreview?: string
 * }}
 */
export function parseTopSelection(text, idMap) {
  let obj
  try {
    const trimmed = text.trim()
    const start = trimmed.indexOf('{')
    const end = trimmed.lastIndexOf('}')
    if (start < 0 || end < start) {
      return {
        ok: false,
        abstain: false,
        shortIds: [],
        realIds: [],
        parseError: 'no_json_object',
        rawPreview: trimmed.slice(0, 200)
      }
    }
    obj = JSON.parse(trimmed.slice(start, end + 1))
  } catch (err) {
    return {
      ok: false,
      abstain: false,
      shortIds: [],
      realIds: [],
      parseError: err instanceof Error ? err.message : String(err),
      rawPreview: text.slice(0, 200)
    }
  }

  const top = obj?.top
  if (top === 'none' || top === null) {
    return { ok: true, abstain: true, shortIds: [], realIds: [] }
  }
  if (!Array.isArray(top)) {
    return {
      ok: false,
      abstain: false,
      shortIds: [],
      realIds: [],
      parseError: 'top_not_array_or_none',
      rawPreview: text.slice(0, 200)
    }
  }

  const shortIds = []
  const realIds = []
  const seen = new Set()
  for (const raw of top) {
    const short = String(raw).trim()
    if (!short || seen.has(short)) continue
    const real = idMap[short]
    if (!real) {
      return {
        ok: false,
        abstain: false,
        shortIds,
        realIds,
        parseError: `unmapped_index:${short}`,
        rawPreview: text.slice(0, 200)
      }
    }
    seen.add(short)
    shortIds.push(short)
    realIds.push(real)
    if (realIds.length >= 5) break
  }

  if (realIds.length === 0) {
    return {
      ok: false,
      abstain: false,
      shortIds: [],
      realIds: [],
      parseError: 'empty_top_array',
      rawPreview: text.slice(0, 200)
    }
  }

  return { ok: true, abstain: false, shortIds, realIds }
}

/**
 * A2：A1 结果上叠加领先者保护（确定性，不再调 LLM）。
 * @param {string[]} a1Ids
 * @param {{ leaderId: string|null, protected: boolean }} leader
 * @param {boolean} abstain
 */
export function applyLeaderGuard(a1Ids, leader, abstain) {
  if (abstain || !leader?.protected || !leader.leaderId) {
    return [...a1Ids]
  }
  const leaderId = leader.leaderId
  const rest = a1Ids.filter(id => id !== leaderId)
  return [leaderId, ...rest].slice(0, 5)
}

function splitSentences(text) {
  const parts = text
    .split(/(?<=[.!?。！？])\s+/)
    .map(s => s.trim())
    .filter(Boolean)
  return parts.length > 0 ? parts : [text]
}

function tokenizeClue(clue) {
  return String(clue)
    .toLowerCase()
    .split(/[^a-z0-9\u4e00-\u9fff]+/i)
    .map(t => t.trim())
    .filter(t => t.length >= 2)
}

function clip(s, max) {
  if (s.length <= max) return s
  return `${s.slice(0, Math.max(0, max - 1)).trimEnd()}…`
}
