/**
 * 页内选区富文本提取（Markdown 含图）。
 * content script / 页内 API 共用；纯 DOM，无 chrome.*。
 */

import { optionalProp } from '@/core/common/optional-props'
import { extractHighlightAnchorFromRange } from '@/core/capture/highlight-anchor'
import { serializeRangeToMarkdown } from '@/core/capture/selection-dom-to-markdown'
import {
  TEXT_EXCERPT_CONTEXT_MAX_LENGTH,
  normalizeTextExcerptSelection,
  type NormalizedTextExcerptSelection
} from '@/core/capture/text-excerpt-selection'

export type RichSelectionExtract = NormalizedTextExcerptSelection

const SKIP_CONTEXT_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'])

/**
 * 从当前 Selection 提取可保存正文：含图时为 Markdown；纯文本保持可读字面。
 * 纯图选区（toString 为空但含 img）亦须返回媒体引用，禁止当空选区。
 * 同时提取原位锚点（三件套 + normVersion），历史 contextBefore/contextAfter 保留兼容。
 */
export function extractRichSelectionFromSelection(
  selection: Selection | null | undefined,
  baseHref: string
): RichSelectionExtract | null {
  if (!selection || selection.rangeCount === 0) {
    return null
  }

  const range = selection.getRangeAt(0)
  const markdown = serializeRangeToMarkdown(range, baseHref)
  const plain = selection.toString().trim()
  const selectedText = markdown.trim() || plain
  if (!selectedText) {
    return null
  }

  // 用 Range 边界向前后遍历文本节点取上下文；禁止对 commonAncestor.textContent 做整串 indexOf
  //（长段落跨节点 / 空白折叠差异会导致匹配失败，contextBefore/After 静默为空）。
  const contextBefore = trimOrUndefined(
    collectTextBeforeBoundary(
      range.startContainer,
      range.startOffset,
      TEXT_EXCERPT_CONTEXT_MAX_LENGTH
    )
  )
  const contextAfter = trimOrUndefined(
    collectTextAfterBoundary(range.endContainer, range.endOffset, TEXT_EXCERPT_CONTEXT_MAX_LENGTH)
  )

  const anchor = extractHighlightAnchorFromRange(range)

  return normalizeTextExcerptSelection({
    selectedText,
    ...optionalProp('contextBefore', contextBefore),
    ...optionalProp('contextAfter', contextAfter),
    ...optionalProp('anchor', anchor)
  })
}

function trimOrUndefined(value: string): string | undefined {
  const trimmed = value.trim()
  return trimmed || undefined
}

/** 取 Range 起点之前最多 maxLength 个字符（紧邻选区的末尾切片）。 */
function collectTextBeforeBoundary(container: Node, offset: number, maxLength: number): string {
  if (maxLength <= 0) {
    return ''
  }

  const chunks: string[] = []
  let remaining = maxLength

  if (container.nodeType === Node.TEXT_NODE) {
    const text = (container.nodeValue ?? '').slice(0, Math.max(0, offset))
    if (text) {
      const slice = text.slice(-remaining)
      chunks.unshift(slice)
      remaining -= slice.length
    }
    let current = previousTextNode(container)
    while (current && remaining > 0) {
      const nodeText = current.nodeValue ?? ''
      const slice = nodeText.slice(-remaining)
      chunks.unshift(slice)
      remaining -= slice.length
      current = previousTextNode(current)
    }
    return chunks.join('')
  }

  // Element：offset 为子节点下标；边界在 childNodes[offset] 之前
  const element = container
  for (let i = Math.min(offset, element.childNodes.length) - 1; i >= 0 && remaining > 0; i -= 1) {
    const collected = collectTextFromSubtree(element.childNodes[i]!, remaining, 'end')
    if (collected) {
      chunks.unshift(collected)
      remaining -= collected.length
    }
  }

  let current = previousTextNode(element)
  while (current && remaining > 0) {
    const nodeText = current.nodeValue ?? ''
    const slice = nodeText.slice(-remaining)
    chunks.unshift(slice)
    remaining -= slice.length
    current = previousTextNode(current)
  }

  return chunks.join('')
}

/** 取 Range 终点之后最多 maxLength 个字符（紧邻选区的开头切片）。 */
function collectTextAfterBoundary(container: Node, offset: number, maxLength: number): string {
  if (maxLength <= 0) {
    return ''
  }

  const chunks: string[] = []
  let remaining = maxLength

  if (container.nodeType === Node.TEXT_NODE) {
    const raw = container.nodeValue ?? ''
    const text = raw.slice(Math.max(0, Math.min(raw.length, offset)))
    if (text) {
      const slice = text.slice(0, remaining)
      chunks.push(slice)
      remaining -= slice.length
    }
    let current = nextTextNode(container)
    while (current && remaining > 0) {
      const nodeText = current.nodeValue ?? ''
      const slice = nodeText.slice(0, remaining)
      chunks.push(slice)
      remaining -= slice.length
      current = nextTextNode(current)
    }
    return chunks.join('')
  }

  // Element：offset 为子节点下标；边界在 childNodes[offset] 之前（之后的子树为 after）
  const element = container
  for (let i = Math.max(0, offset); i < element.childNodes.length && remaining > 0; i += 1) {
    const collected = collectTextFromSubtree(element.childNodes[i]!, remaining, 'start')
    if (collected) {
      chunks.push(collected)
      remaining -= collected.length
    }
  }

  let current = nextTextNode(element)
  while (current && remaining > 0) {
    const nodeText = current.nodeValue ?? ''
    const slice = nodeText.slice(0, remaining)
    chunks.push(slice)
    remaining -= slice.length
    current = nextTextNode(current)
  }

  return chunks.join('')
}

function collectTextFromSubtree(root: Node, maxLength: number, prefer: 'start' | 'end'): string {
  if (maxLength <= 0) {
    return ''
  }
  if (root.nodeType === Node.TEXT_NODE) {
    const text = root.nodeValue ?? ''
    return prefer === 'end' ? text.slice(-maxLength) : text.slice(0, maxLength)
  }
  if (root.nodeType === Node.ELEMENT_NODE && SKIP_CONTEXT_TAGS.has(root.nodeName.toUpperCase())) {
    return ''
  }

  const parts: string[] = []
  let remaining = maxLength
  if (prefer === 'start') {
    for (let i = 0; i < root.childNodes.length && remaining > 0; i += 1) {
      const part = collectTextFromSubtree(root.childNodes[i]!, remaining, 'start')
      if (part) {
        parts.push(part)
        remaining -= part.length
      }
    }
    return parts.join('')
  }

  for (let i = root.childNodes.length - 1; i >= 0 && remaining > 0; i -= 1) {
    const part = collectTextFromSubtree(root.childNodes[i]!, remaining, 'end')
    if (part) {
      parts.unshift(part)
      remaining -= part.length
    }
  }
  return parts.join('')
}

function previousTextNode(from: Node): Text | null {
  let current: Node | null = from
  while (current) {
    let sibling = current.previousSibling
    while (sibling) {
      const found = lastTextNodeIn(sibling)
      if (found) {
        return found
      }
      sibling = sibling.previousSibling
    }
    current = current.parentNode
  }
  return null
}

function nextTextNode(from: Node): Text | null {
  let current: Node | null = from
  while (current) {
    let sibling = current.nextSibling
    while (sibling) {
      const found = firstTextNodeIn(sibling)
      if (found) {
        return found
      }
      sibling = sibling.nextSibling
    }
    current = current.parentNode
  }
  return null
}

function firstTextNodeIn(root: Node): Text | null {
  if (root.nodeType === Node.TEXT_NODE) {
    return root as Text
  }
  if (root.nodeType === Node.ELEMENT_NODE && SKIP_CONTEXT_TAGS.has(root.nodeName.toUpperCase())) {
    return null
  }
  for (let i = 0; i < root.childNodes.length; i += 1) {
    const found = firstTextNodeIn(root.childNodes[i]!)
    if (found) {
      return found
    }
  }
  return null
}

function lastTextNodeIn(root: Node): Text | null {
  if (root.nodeType === Node.TEXT_NODE) {
    return root as Text
  }
  if (root.nodeType === Node.ELEMENT_NODE && SKIP_CONTEXT_TAGS.has(root.nodeName.toUpperCase())) {
    return null
  }
  for (let i = root.childNodes.length - 1; i >= 0; i -= 1) {
    const found = lastTextNodeIn(root.childNodes[i]!)
    if (found) {
      return found
    }
  }
  return null
}
