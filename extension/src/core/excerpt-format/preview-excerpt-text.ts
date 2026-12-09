/**
 * 扫读卡摘录展示文本：检测为真才去符号，否则逐字原文。
 */

import type { CaptureEntry } from '@/core/memory/capture-entry-model'
import { detectMarkdown } from '@/core/excerpt-format/detect-markdown'
import { stripMarkdownForPreview } from '@/core/excerpt-format/strip-markdown-for-preview'

/** 显示层派生；存储侧 `selectedText` 不变。 */
export function previewExcerptText(text: string, captureEntry?: CaptureEntry): string {
  if (!detectMarkdown(text, captureEntry)) {
    return text
  }
  return stripMarkdownForPreview(text)
}
