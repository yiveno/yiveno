/**
 * 文档序列化 A/B（2B-0）。
 * A：正文前 400 字截断
 * B：标题 + 命中滑窗 + 附注，合计约 450 字
 */

/**
 * @param {{ title?: string, excerpt?: string, note?: string, hitWindow?: string }} doc
 * @returns {string}
 */
export function serializeA(doc) {
  const body = String(doc.excerpt ?? '')
  return body.slice(0, 400)
}

/**
 * @param {{ title?: string, excerpt?: string, note?: string, hitWindow?: string }} doc
 * @returns {string}
 */
export function serializeB(doc) {
  const title = String(doc.title ?? '').trim()
  const hit = String(doc.hitWindow ?? '').trim() || String(doc.excerpt ?? '').slice(0, 280)
  const note = String(doc.note ?? '').trim()
  const parts = []
  if (title) parts.push(`Title: ${title}`)
  if (hit) parts.push(`Hit: ${hit}`)
  if (note) parts.push(`Note: ${note}`)
  const joined = parts.join('\n')
  return joined.slice(0, 450)
}

/**
 * @param {'A' | 'B'} mode
 * @param {{ title?: string, excerpt?: string, note?: string, hitWindow?: string }} doc
 */
export function serializeDoc(mode, doc) {
  return mode === 'A' ? serializeA(doc) : serializeB(doc)
}
