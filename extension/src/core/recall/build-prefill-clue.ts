/**
 * 从摘录正文抽出适合预填到找回框的短线索（纯函数）。
 *
 * `buildRecallPrefillClue`：业务意图「预填短线索进 composer」，属数据/交互契约，可字符截断。
 */

import { replaceMarkdownImagesWithAlt } from '@/core/excerpt-format/extract-markdown-images'

/**
 * 预填线索最大字符数（中英混排按 code unit 截；业务上限，非布局省略）。
 * 选区富线索需保留更多字面；可见截断仍交给 composer CSS。
 */
export const RECALL_PREFILL_CLUE_MAX = 120

/** 压缩空白并截出预填线索；空串返回 null。含图 Markdown 先投影为 alt 字面。 */
export function buildRecallPrefillClue(selectedText: string): string | null {
  const compact = replaceMarkdownImagesWithAlt(selectedText).replace(/\s+/g, ' ').trim()
  if (!compact) {
    return null
  }
  if (compact.length <= RECALL_PREFILL_CLUE_MAX) {
    return compact
  }
  return `${compact.slice(0, RECALL_PREFILL_CLUE_MAX - 1)}…`
}
