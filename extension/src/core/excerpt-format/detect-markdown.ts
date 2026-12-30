/**
 * 摘录正文是否像 Markdown（保守计分；仅显示层决策，不改存储）。
 */

import { SELECTION_MISSING_IMAGE_URL } from '@/core/capture/selection-dom-to-markdown'
import type { CaptureEntry } from '@/core/memory/capture-entry-model'
import {
  extractMarkdownImages,
  hasParseableHttpMarkdownImage
} from '@/core/excerpt-format/extract-markdown-images'

/** ATX 标题：行首 1–6 个井号后必须有空格。 */
const RE_ATX_HEADING = /^#{1,6} /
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

/** ATX 标题行数达到此阈值视为强信号（与围栏/表格同级）。 */
const ATX_HEADING_STRONG_MIN = 3 as const

/** 统计 ATX 标题行（井号后须有空格；不含 `#hashtag`）。 */
function countAtxHeadingLines(text: string): number {
  let count = 0
  for (const line of text.split('\n')) {
    if (RE_ATX_HEADING.test(line)) {
      count += 1
    }
  }
  return count
}

/**
 * 正文是否含可投影的 Markdown 图片（http(s) 或选区缺失哨兵）。
 * 用于详情进排版，避免「有图语法却被当纯文本」静默丢占位。
 */
function hasProjectableMarkdownImage(text: string): boolean {
  if (hasParseableHttpMarkdownImage(text)) {
    return true
  }
  return extractMarkdownImages(text).some(img => img.rawUrl.trim() === SELECTION_MISSING_IMAGE_URL)
}

/**
 * 保守检测：命中 ≥2 类信号，或围栏/表格/可投影图片/ATX 标题行≥3 任一强信号 → true。
 * `region_capture`：无图时恒否（框选 OCR/纯文本不当 Markdown）；**仅含可投影图片时进排版**。
 * 单普通链接仍须凑满两类，不因单链接放宽。
 */
export function detectMarkdown(text: string, captureEntry?: CaptureEntry): boolean {
  if (!text) {
    return false
  }

  const hasImage = hasProjectableMarkdownImage(text)

  // 框选：只放开「含图」强信号，其它 Markdown 形貌仍不当排版（OCR/纯文本防误判）
  if (captureEntry === 'region_capture') {
    return hasImage
  }

  const hasFence = RE_FENCE.test(text)
  const hasTable = RE_TABLE_SEP.test(text)
  const atxHeadingCount = countAtxHeadingLines(text)
  // 可投影图片 / 围栏 / 表格 / 多 ATX 标题同属强信号
  if (hasFence || hasTable || hasImage || atxHeadingCount >= ATX_HEADING_STRONG_MIN) {
    return true
  }

  let classes = 0
  if (atxHeadingCount >= 1) {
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
