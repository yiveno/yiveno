/**
 * SANE LLM 输出解析：{selectedIds[], abstain}；引用校验，非法丢弃。
 */

import type { SaneSelectionParsed } from '@/core/recall/sane/sane-types'

const MAX_SELECTED = 5

/**
 * 解析 structured JSON。
 * - abstain=true → selectedIds 清空
 * - selectedIds 中不在 idMap（短序号）或 candidateIdSet（真实 id）的项丢弃
 * - 去重保序；截前 5
 */
export function parseSaneSelection(
  text: string,
  options: {
    /** 短序号 → 真实 id（优先） */
    idMap?: Record<string, string>
    /** 合法真实 id 集（无 idMap 时直校验） */
    candidateIdSet?: ReadonlySet<string>
  }
): SaneSelectionParsed {
  let obj: unknown
  try {
    const trimmed = text.trim()
    const start = trimmed.indexOf('{')
    const end = trimmed.lastIndexOf('}')
    if (start < 0 || end < start) {
      return {
        ok: false,
        abstain: false,
        selectedIds: [],
        parseError: 'no_json_object'
      }
    }
    obj = JSON.parse(trimmed.slice(start, end + 1))
  } catch (err) {
    return {
      ok: false,
      abstain: false,
      selectedIds: [],
      parseError: err instanceof Error ? err.message : String(err)
    }
  }

  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { ok: false, abstain: false, selectedIds: [], parseError: 'not_object' }
  }

  const record = obj as Record<string, unknown>
  const abstain = record.abstain === true

  if (abstain) {
    return { ok: true, abstain: true, selectedIds: [] }
  }

  const rawSelected = record.selectedIds
  if (!Array.isArray(rawSelected)) {
    // 兼容探针旧形 {"top":[...]} / {"top":"none"}
    if (record.top === 'none' || record.top === null) {
      return { ok: true, abstain: true, selectedIds: [] }
    }
    if (Array.isArray(record.top)) {
      return mapSelectedList(record.top, options)
    }
    return {
      ok: false,
      abstain: false,
      selectedIds: [],
      parseError: 'selectedIds_not_array'
    }
  }

  return mapSelectedList(rawSelected, options)
}

function mapSelectedList(
  raw: unknown[],
  options: {
    idMap?: Record<string, string>
    candidateIdSet?: ReadonlySet<string>
  }
): SaneSelectionParsed {
  const selectedIds: string[] = []
  const seen = new Set<string>()
  const idMap = options.idMap
  const candidateIdSet = options.candidateIdSet

  for (const rawId of raw) {
    if (selectedIds.length >= MAX_SELECTED) break
    const token = String(rawId ?? '').trim()
    if (!token || seen.has(token)) continue

    let realId: string | null = null
    if (idMap && Object.prototype.hasOwnProperty.call(idMap, token)) {
      realId = idMap[token] ?? null
    } else if (candidateIdSet?.has(token)) {
      realId = token
    } else if (idMap) {
      // 非法短序号：丢弃，不整单失败
      continue
    } else {
      continue
    }

    if (!realId || seen.has(realId)) continue
    if (candidateIdSet && !candidateIdSet.has(realId)) continue
    seen.add(token)
    seen.add(realId)
    selectedIds.push(realId)
  }

  if (selectedIds.length === 0) {
    return {
      ok: false,
      abstain: false,
      selectedIds: [],
      parseError: 'empty_selected_after_filter'
    }
  }

  return { ok: true, abstain: false, selectedIds }
}
