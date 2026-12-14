/**
 * 探针候选序列化：标题 + 摘要/附注，合计约 450 字。
 * 仅 eval；不进生产。
 */

/**
 * @param {{ title?: string, snippet?: string, note?: string }} cand
 * @returns {string}
 */
export function serializeCandidate(cand) {
  const title = String(cand.title ?? '').trim()
  const snippet = String(cand.snippet ?? '').trim()
  const note = String(cand.note ?? '').trim()
  const parts = []
  if (title) parts.push(`Title: ${title}`)
  if (snippet) parts.push(`Snippet: ${snippet}`)
  if (note) parts.push(`Note: ${note}`)
  return parts.join('\n').slice(0, 450)
}
