/**
 * 为 MemoryItem 拼 embedding 输入文本（本机 Hybrid / Worker embed）。
 * 截断控制长度，避免烧配额与超模型窗口。
 */

import { replaceMarkdownImagesWithAlt } from '@/core/excerpt-format/extract-markdown-images'
import type { MemoryItem } from '@/core/memory/memory-item'
import { getAliveNoteBodiesOverride } from '@/core/memory/alive-note-bodies-override'

const MAX_TITLE = 200
const MAX_EXCERPT = 800
const MAX_NOTE = 400
const MAX_KEYWORDS = 200
const MAX_TOTAL = 2000

/**
 * 现行 embedding 文本拼接契约版本（title/excerpt|summary/note/keywords）。
 * 改拼接字段集时递增；写向量时同写，缺/旧版视为须回填。
 */
export const CURRENT_EMBEDDING_TEXT_VERSION = 1

function clip(value: string | undefined, max: number): string {
  const trimmed = value?.trim() ?? ''
  if (!trimmed) {
    return ''
  }
  return trimmed.length <= max ? trimmed : trimmed.slice(0, max)
}

/** 摘录正文投影：去图片地址留 alt，避免长签名 URL 饿死 embedding 窗口。 */
function clipExcerptBody(value: string | undefined, max: number): string {
  if (!value) {
    return ''
  }
  return clip(replaceMarkdownImagesWithAlt(value), max)
}

/**
 * 从 MemoryItem 拼可嵌入文本：标题 / 摘录 / 附注 / keywords。
 * 摘录侧对 Markdown 图片去噪（不改存储 selectedText）。
 */
export function buildEmbeddingTextFromMemoryItem(item: MemoryItem): string {
  const title =
    item.type === 'bookmark'
      ? clip(item.clues.title ?? item.payload.title, MAX_TITLE)
      : clip(item.clues.title ?? item.payload.pageTitle, MAX_TITLE)
  const excerpt =
    item.type === 'text_excerpt'
      ? clipExcerptBody(item.clues.textExcerpt ?? item.payload.selectedText, MAX_EXCERPT)
      : clipExcerptBody(item.clues.textExcerpt ?? item.clues.summary, MAX_EXCERPT)
  const override = getAliveNoteBodiesOverride(item)
  const noteSource =
    override != null && override.length > 0
      ? override.map(entry => entry.body).join('\n')
      : (item.clues.note ?? '')
  const note = clip(noteSource, MAX_NOTE)
  const keywords = clip(item.clues.keywords.join(' '), MAX_KEYWORDS)

  const parts = [title, excerpt, note, keywords].filter(Boolean)
  const joined = parts.join('\n').trim()
  if (joined.length <= MAX_TOTAL) {
    return joined
  }
  return joined.slice(0, MAX_TOTAL)
}
