/**
 * Getting Started 书签口语建议：从真实书签标题生成 1–3 条口语 clue。
 * 禁止内容别名灰名单；仅固定模板 + 标题字面。
 */

import type { MessageKey } from '@/core/i18n/message-keys'
import type { TranslateFn } from '@/core/i18n/translate'

export interface GettingStartedBookmarkSampleSource {
  kind: 'folder' | 'bookmark'
  title: string
  /** 保存/创建时刻 ISO；近者优先 */
  savedAt?: string
}

export interface GettingStartedBookmarkSample {
  title: string
  /** 口语样句（已按 UI 语言解析） */
  clue: string
}

/** 固定口语模板键（按条轮换；不含内容词典）。 */
const ORAL_CLUE_TEMPLATE_KEYS = [
  'getting_started_sample_clue_article_about',
  'getting_started_sample_clue_saved_about',
  'getting_started_sample_clue_wanted_to_read'
] as const satisfies readonly MessageKey[]

/** 单条兜底口语（无标题时）。 */
export function formatGettingStartedBookmarkClue(title: string, translate: TranslateFn): string {
  const trimmed = title.trim().replace(/\s+/g, ' ')
  if (!trimmed) {
    return translate('getting_started_sample_clue_fallback')
  }
  return translate(ORAL_CLUE_TEMPLATE_KEYS[0], [trimmed])
}

function listEligibleBookmarks(
  nodes: readonly GettingStartedBookmarkSampleSource[]
): GettingStartedBookmarkSampleSource[] {
  const bookmarks = nodes.filter(node => {
    if (node.kind !== 'bookmark') {
      return false
    }
    return node.title.trim().length > 0
  })
  return [...bookmarks].sort((a, b) => {
    const aTime = a.savedAt ? Date.parse(a.savedAt) : Number.NaN
    const bTime = b.savedAt ? Date.parse(b.savedAt) : Number.NaN
    const aOk = Number.isFinite(aTime)
    const bOk = Number.isFinite(bTime)
    if (aOk && bOk) {
      return bTime - aTime
    }
    if (aOk) {
      return -1
    }
    if (bOk) {
      return 1
    }
    return 0
  })
}

/**
 * 从扁平书签索引挑一条：仅 bookmark、非空 title，savedAt 近者优先。
 */
export function pickGettingStartedBookmarkSample(
  nodes: readonly GettingStartedBookmarkSampleSource[],
  translate: TranslateFn
): GettingStartedBookmarkSample | null {
  const samples = listGettingStartedBookmarkSuggestions(nodes, translate, 1)
  return samples[0] ?? null
}

/**
 * 抽最多 `limit` 条不同书签标题 → 口语建议（近者优先，模板轮换）。
 */
export function listGettingStartedBookmarkSuggestions(
  nodes: readonly GettingStartedBookmarkSampleSource[],
  translate: TranslateFn,
  limit = 3
): GettingStartedBookmarkSample[] {
  const max = Math.max(0, Math.min(limit, ORAL_CLUE_TEMPLATE_KEYS.length))
  const sorted = listEligibleBookmarks(nodes)
  const out: GettingStartedBookmarkSample[] = []
  const seenTitles = new Set<string>()
  for (const node of sorted) {
    if (out.length >= max) {
      break
    }
    const title = node.title.trim().replace(/\s+/g, ' ')
    const key = title.toLowerCase()
    if (seenTitles.has(key)) {
      continue
    }
    seenTitles.add(key)
    const templateKey = ORAL_CLUE_TEMPLATE_KEYS[out.length]
    if (!templateKey) {
      break
    }
    out.push({
      title,
      clue: translate(templateKey, [title])
    })
  }
  return out
}

/** 解析最终展示 clue 列表：有样句用样句，否则单条 fallback。 */
export function resolveGettingStartedSampleSuggestions(
  nodes: readonly GettingStartedBookmarkSampleSource[],
  fallbackClue: string,
  translate: TranslateFn
): GettingStartedBookmarkSample[] {
  const samples = listGettingStartedBookmarkSuggestions(nodes, translate, 3)
  if (samples.length > 0) {
    return samples
  }
  const fallback = fallbackClue.trim() || translate('getting_started_sample_clue_fallback')
  return [{ title: '', clue: fallback }]
}
