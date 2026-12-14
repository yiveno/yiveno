/**
 * 摘录正文是否像 Markdown（保守计分；仅显示层决策，不改存储）。
 */

import type { CaptureEntry } from '@/core/memory/capture-entry-model'
import { hasParseableHttpMarkdownImage } from '@/core/excerpt-format/extract-markdown-images'

/** ATX 标题：行首 1–6 个井号后必须有空格。 */
const RE_ATX_HEADING = /^#{1,6} /m
/** 围栏开/闭：行首三个反引号。 */
const RE_FENCE = /^```/m
/** GFM 表格分隔行（含可选对齐冒号）。 */
const RE_TABLE_SEP = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/m
/** 无序/有序列表行（连字符/星号/加号或数字加点后有空格）。 */
const RE_LIST_LINE = /^(\s*)([-*+]|\d+\.)\s+\S/
/** 引用行：大于号后有空格。 */
const RE_BLOCKQUOTE = /^>\s/m
/** 粗体对：至少一对双星号包裹。 */
const RE_BOLD_PAIR = /\*\*[^*\n]+\*\*/
/** Markdown 链接语法。 */
const RE_MD_LINK = /\[[^\]]*]\([^)]+\)/

/**
 * 保守检测：命中 ≥2 类信号，或围栏/表格/可解析 http(s) 图片任一强信号 → true。
 * `region_capture` 恒否（框选 OCR/纯文本，不当 Markdown）。
 * 单普通链接仍须凑满两类，不因单链接放宽。
 */
export function detectMarkdown(text: string, captureEntry?: CaptureEntry): boolean {
  if (captureEntry === 'region_capture') {
    return false
  }
  if (!text) {
    return false
  }

  const hasFence = RE_FENCE.test(text)
  const hasTable = RE_TABLE_SEP.test(text)
  // 可解析 http(s) 图片与围栏/表格同属强信号（单图摘录进排版视图）
  if (hasFence || hasTable || hasParseableHttpMarkdownImage(text)) {
    return true
  }

  let classes = 0
  if (RE_ATX_HEADING.test(text)) {
    classes += 1
  }
  if (RE_BLOCKQUOTE.test(text)) {
    classes += 1
  }
  if (RE_BOLD_PAIR.test(text)) {
    classes += 1
  }
  if (RE_MD_LINK.test(text)) {
    classes += 1
  }

  let listLines = 0
  for (const line of text.split('\n')) {
    if (RE_LIST_LINE.test(line)) {
      listLines += 1
      if (listLines >= 2) {
        break
      }
    }
  }
  if (listLines >= 2) {
    classes += 1
  }

  return classes >= 2
}
