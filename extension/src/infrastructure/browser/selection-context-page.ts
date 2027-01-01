import type { HighlightAnchor } from '@/core/capture/highlight-anchor'

/**
 * 在页面上下文执行：提取选区及前后少量上下文 + 原位锚点（v1）。
 * 必须自包含，不可引用外部运行时变量（供 chrome.scripting.executeScript 序列化）。
 *
 * 历史 contextBefore/After：取与锚点同一次 Range 规范化遍历的全文，按 start/end 切至多 80 字符。
 * 禁止对 commonAncestor.textContent / selectedText 做整串 indexOf（长段落跨节点 / 空白差异会静默丢上下文）。
 */
export function extractSelectionContextOnPage(): {
  selectedText: string
  contextBefore?: string
  contextAfter?: string
  anchor?: HighlightAnchor
} | null {
  const maxContextLength = 80
  const maxAnchorContextLength = 64
  const maxAnchorExactLength = 10_000
  const maxAnchorXPathLength = 2048
  const selection = window.getSelection()
  if (!selection || selection.rangeCount === 0) {
    return null
  }

  const selectedText = selection.toString().trim()
  if (!selectedText) {
    return null
  }

  const range = selection.getRangeAt(0)

  const buildXPath = (node: Node | null): string | null => {
    if (!node) {
      return null
    }
    const segments: string[] = []
    let current: Node | null = node
    while (current && current.nodeType !== 9) {
      const parent: Node | null = current.parentNode
      if (!parent) {
        return null
      }
      if (current.nodeType === 3) {
        let index = 1
        let sibling = current.previousSibling
        while (sibling) {
          if (sibling.nodeType === 3) {
            index += 1
          }
          sibling = sibling.previousSibling
        }
        segments.push(`text()[${index}]`)
      } else if (current.nodeType === 1) {
        const tag = current.nodeName.toLowerCase()
        let index = 1
        let sibling = current.previousSibling
        while (sibling) {
          if (sibling.nodeType === 1 && sibling.nodeName.toLowerCase() === tag) {
            index += 1
          }
          sibling = sibling.previousSibling
        }
        segments.push(`${tag}[${index}]`)
      } else {
        return null
      }
      current = parent
    }
    if (!current || current.nodeType !== 9 || segments.length === 0) {
      return null
    }
    segments.reverse()
    const xpath = `/${segments.join('/')}`
    return xpath.length <= maxAnchorXPathLength ? xpath : null
  }

  /**
   * 与锚点同算法的规范化全文遍历；产出 fullText + 选区 [start,end)。
   * 锚点组装失败时仍用该结果切上下文，禁止回退 indexOf。
   */
  const walkNormalizedSelection = (): { fullText: string; start: number; end: number } | null => {
    if (range.collapsed) {
      return null
    }
    const root = document.body ?? document.documentElement
    if (!root) {
      return null
    }
    const skipTags = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'])
    const blockTags = new Set([
      'ADDRESS',
      'ARTICLE',
      'ASIDE',
      'BLOCKQUOTE',
      'BR',
      'DD',
      'DETAILS',
      'DIALOG',
      'DIV',
      'DL',
      'DT',
      'FIELDSET',
      'FIGCAPTION',
      'FIGURE',
      'FOOTER',
      'FORM',
      'H1',
      'H2',
      'H3',
      'H4',
      'H5',
      'H6',
      'HEADER',
      'HR',
      'LI',
      'MAIN',
      'NAV',
      'OL',
      'P',
      'PRE',
      'SECTION',
      'SUMMARY',
      'TABLE',
      'TBODY',
      'TD',
      'TFOOT',
      'TH',
      'THEAD',
      'TR',
      'UL'
    ])
    const parts: string[] = []
    let normLen = 0
    let lastWasSpace = true
    let startPos = -1
    let endPos = -1

    const pushSpaceBoundary = () => {
      if (!lastWasSpace) {
        parts.push(' ')
        normLen += 1
        lastWasSpace = true
      }
    }

    const appendNormalized = (raw: string) => {
      if (!raw) {
        return
      }
      const normalized = raw.normalize('NFKC')
      for (let i = 0; i < normalized.length; i += 1) {
        const ch = normalized[i]!
        if (/\s/u.test(ch)) {
          if (!lastWasSpace) {
            parts.push(' ')
            normLen += 1
            lastWasSpace = true
          }
        } else {
          parts.push(ch)
          normLen += 1
          lastWasSpace = false
        }
      }
    }

    const walk = (node: Node) => {
      if (node.nodeType === 1) {
        const tag = node.nodeName.toUpperCase()
        if (skipTags.has(tag)) {
          return
        }
        const isBlock = blockTags.has(tag)
        if (isBlock) {
          pushSpaceBoundary()
        }
        if (node === range.startContainer && range.startOffset === 0) {
          startPos = normLen
        }
        if (node === range.endContainer && range.endOffset === 0) {
          endPos = normLen
        }
        const children = node.childNodes
        for (let i = 0; i < children.length; i += 1) {
          walk(children[i]!)
          if (node === range.startContainer && range.startOffset === i + 1) {
            startPos = normLen
          }
          if (node === range.endContainer && range.endOffset === i + 1) {
            endPos = normLen
          }
        }
        if (isBlock) {
          pushSpaceBoundary()
        }
        return
      }
      if (node.nodeType === 3) {
        const raw = node.nodeValue ?? ''
        const isStart = node === range.startContainer
        const isEnd = node === range.endContainer
        if (!isStart && !isEnd) {
          appendNormalized(raw)
          return
        }
        const clampedStart = isStart ? Math.max(0, Math.min(raw.length, range.startOffset)) : -1
        const clampedEnd = isEnd ? Math.max(0, Math.min(raw.length, range.endOffset)) : -1
        if (isStart && isEnd) {
          const lo = Math.min(clampedStart, clampedEnd)
          const hi = Math.max(clampedStart, clampedEnd)
          appendNormalized(raw.slice(0, lo))
          startPos = normLen
          appendNormalized(raw.slice(lo, hi))
          endPos = normLen
          appendNormalized(raw.slice(hi))
          return
        }
        if (isStart) {
          appendNormalized(raw.slice(0, clampedStart))
          startPos = normLen
          appendNormalized(raw.slice(clampedStart))
          return
        }
        appendNormalized(raw.slice(0, clampedEnd))
        endPos = normLen
        appendNormalized(raw.slice(clampedEnd))
      }
    }

    walk(root)
    if (startPos < 0 || endPos < 0 || endPos < startPos) {
      return null
    }
    let fullText = parts.join('')
    if (fullText.endsWith(' ')) {
      fullText = fullText.slice(0, -1)
    }
    let start = Math.max(0, Math.min(fullText.length, startPos))
    let end = Math.max(start, Math.min(fullText.length, endPos))
    while (start < end && fullText[start] === ' ') {
      start += 1
    }
    while (end > start && fullText[end - 1] === ' ') {
      end -= 1
    }
    if (start >= end) {
      return null
    }
    return { fullText, start, end }
  }

  const walked = walkNormalizedSelection()

  let contextBefore: string | undefined
  let contextAfter: string | undefined
  if (walked) {
    const before = walked.fullText
      .slice(Math.max(0, walked.start - maxContextLength), walked.start)
      .trim()
    const after = walked.fullText
      .slice(walked.end, Math.min(walked.fullText.length, walked.end + maxContextLength))
      .trim()
    contextBefore = before || undefined
    contextAfter = after || undefined
  }

  let anchor: HighlightAnchor | undefined
  if (walked) {
    const startContainerPath = buildXPath(range.startContainer)
    const endContainerPath = buildXPath(range.endContainer)
    const exact = walked.fullText.slice(walked.start, walked.end).slice(0, maxAnchorExactLength)
    if (startContainerPath && endContainerPath && exact) {
      const prefix = walked.fullText.slice(
        Math.max(0, walked.start - maxAnchorContextLength),
        walked.start
      )
      const suffix = walked.fullText.slice(
        walked.end,
        Math.min(walked.fullText.length, walked.end + maxAnchorContextLength)
      )
      anchor = {
        normVersion: 1,
        quote: { exact, prefix, suffix },
        position: { start: walked.start, end: walked.end },
        xpath: {
          startContainer: startContainerPath,
          startOffset: Math.max(0, Math.trunc(range.startOffset)),
          endContainer: endContainerPath,
          endOffset: Math.max(0, Math.trunc(range.endOffset))
        }
      }
    }
  }

  return {
    selectedText,
    ...(contextBefore ? { contextBefore } : {}),
    ...(contextAfter ? { contextAfter } : {}),
    ...(anchor ? { anchor } : {})
  }
}
