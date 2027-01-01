/**
 * 网页划重点原位锚点（Capture-side In-Situ Highlight Anchor）。
 *
 * 架构定位：
 * - 纯 TypeScript + 标准 DOM，无 Zod、无 chrome.*（供 content script IIFE 与 core 复用）。
 * - 捕获侧**只采集与存储**原位锚点三件套 + 文本规范化版本号；**不存储** URL text fragment（`#:~:text=`）。
 * - **不实现**原位跳转 UI、**不实现**重定位算法、**不承诺**找回原位（Q13 裁决 A）。
 *
 * 与历史字段 `contextBefore` / `contextAfter` 的边界：
 * - 历史 `contextBefore` / `contextAfter` 为选区前后至多 80 字符切片：页内自包含路径与锚点
 *   同一次规范化全文 Range 遍历按起止切；core `extractRichSelection` 按 Range 边界文本节点遍历切。
 *   语义、作用域与 `anchor.quote.prefix` / `suffix`（各 ≤64）均不同，不可假设等价。
 * - 历史字段保留以兼容存量 Recall 与旧读取路径；新原位锚点以 `payload.anchor` 为权威。
 *
 * ============================================================================
 * 未来重定位降级规格（SPEC ONLY — 仅规格注释，本阶段严禁实现）
 * ============================================================================
 * 后续若实现「回到原文位置」，必须严格按以下 5 级顺序降级，且遵循核心底线：
 * **误定位比找不到更坏（Mis-positioning is worse than not found）。**
 *
 * 1. XPath 精确命中（`xpath`）：
 *    按 `startContainer` / `startOffset` 与 `endContainer` / `endOffset` 解析 DOM Range；
 *    仅当落地文本经对应 `normVersion` 规范化后与 `quote.exact` 精确一致时接受。
 * 2. TextPosition 全局偏移（`position`）：
 *    按 `normVersion` 构造文档规范化文本，取 `[position.start, position.end)`；
 *    仅当该区间文本与 `quote.exact` 精确一致时接受。
 * 3. Context-first 模糊定位（`quote.prefix` + `quote.exact` + `quote.suffix`）：
 *    以 `prefix` / `suffix` 作为上下文约束在规范化文档文本中搜索 `exact`（允许受控编辑距离）；
 *    必须满足唯一高置信命中（存在多个近似候选且上下文无法区分时拒绝）。
 * 4. Selector-only 模糊定位（仅 `quote.exact`）：
 *    仅当全页存在唯一高置信命中时接受；页面出现多处重复文本或置信度不足时禁止猜选。
 * 5. 诚实报找不到（Honest Not Found）：
 *    上述 4 级均未达置信门槛时，诚实告知用户原页面已变化、未找到原位，禁止静默跳到错误位置。
 */

/** 文本规范化规则版本号（v1：Unicode NFKC + 空白折叠为单空格 + 块级边界空格分隔）。 */
export const HIGHLIGHT_ANCHOR_NORM_VERSION = 1 as const

/** `TextQuoteSelector.prefix` / `suffix` 字符上限（闭区间 32–64 取 64）。 */
export const HIGHLIGHT_ANCHOR_CONTEXT_MAX_CHARS = 64 as const

/** `TextQuoteSelector.exact` 字符上限（与 selectedText 上限对齐）。 */
export const HIGHLIGHT_ANCHOR_EXACT_MAX_CHARS = 10_000 as const

/** XPath 字符串长度安全上限。 */
export const HIGHLIGHT_ANCHOR_XPATH_MAX_LENGTH = 2048 as const

/** W3C Web Annotation TextQuoteSelector 语义。 */
export interface HighlightAnchorTextQuote {
  /** 规范化后的选中正文（≤ 10,000 字符） */
  exact: string
  /** 选区前规范化上下文（至多 64 字符，用于原位定位） */
  prefix: string
  /** 选区后规范化上下文（至多 64 字符，用于原位定位） */
  suffix: string
}

/** W3C Web Annotation TextPositionSelector 语义（全局规范化文档偏移）。 */
export interface HighlightAnchorTextPosition {
  /** 规范化全页文档正文中的起始字符偏移（0-based，含） */
  start: number
  /** 规范化全页文档正文中的结束字符偏移（0-based，不含；start <= end） */
  end: number
}

/** DOM XPath 对（选区起止节点路径 + Range 偏移）。 */
export interface HighlightAnchorXPathPair {
  /** 选区起点节点 XPath（相对 document，如 `/html[1]/body[1]/p[2]/text()[1]`） */
  startContainer: string
  /** 起点节点内偏移（Range.startOffset，非负整数） */
  startOffset: number
  /** 选区终点节点 XPath（相对 document） */
  endContainer: string
  /** 终点节点内偏移（Range.endOffset，非负整数） */
  endOffset: number
}

/**
 * 网页划重点原位锚点（v1）。
 * 严禁包含 `textFragment` 字段。
 */
export interface HighlightAnchor {
  /** 文本规范化版本号（当前固定为 1） */
  normVersion: number
  /** TextQuoteSelector（exact + prefix/suffix 各 ≤ 64 字符） */
  quote: HighlightAnchorTextQuote
  /** TextPosition 全局偏移 */
  position: HighlightAnchorTextPosition
  /** DOM XPath 对 */
  xpath: HighlightAnchorXPathPair
}

const SKIP_ELEMENT_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'])

const BLOCK_BOUNDARY_TAGS = new Set([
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

/**
 * 文本规范化 v1：Unicode NFKC + 任意空白序列折叠为单个 ASCII 空格 + 首尾裁剪。
 */
export function normalizeAnchorTextV1(raw: string): string {
  return raw.normalize('NFKC').replace(/\s+/gu, ' ').trim()
}

/**
 * 为 DOM 节点生成相对 Document 的确定性 1-based XPath。
 * 支持 Element（`tag[k]`）与 Text（`text()[k]`）；游离节点或超长返回 null。
 */
export function buildNodeXPath(node: Node | null | undefined): string | null {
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
  if (xpath.length > HIGHLIGHT_ANCHOR_XPATH_MAX_LENGTH) {
    return null
  }
  return xpath
}

/**
 * 从当前 DOM Range 提取原位锚点（v1）。
 * 选区折叠、无有效文本、游离于文档或超出安全上限时返回 undefined（绝不抛错阻断保存）。
 */
export function extractHighlightAnchorFromRange(
  range: Range | null | undefined,
  rootOverride?: Node | null
): HighlightAnchor | undefined {
  if (!range || range.collapsed) {
    return undefined
  }

  const startContainerPath = buildNodeXPath(range.startContainer)
  const endContainerPath = buildNodeXPath(range.endContainer)
  if (!startContainerPath || !endContainerPath) {
    return undefined
  }

  const doc = range.startContainer.ownerDocument ?? range.commonAncestorContainer.ownerDocument
  const root = rootOverride ?? doc?.body ?? doc?.documentElement
  if (!root) {
    return undefined
  }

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
      if (SKIP_ELEMENT_TAGS.has(tag)) {
        return
      }
      const isBlock = BLOCK_BOUNDARY_TAGS.has(tag)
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
    return undefined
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

  const exact = fullText.slice(start, end).slice(0, HIGHLIGHT_ANCHOR_EXACT_MAX_CHARS)
  if (!exact) {
    return undefined
  }

  const prefix = fullText.slice(Math.max(0, start - HIGHLIGHT_ANCHOR_CONTEXT_MAX_CHARS), start)
  const suffix = fullText.slice(
    end,
    Math.min(fullText.length, end + HIGHLIGHT_ANCHOR_CONTEXT_MAX_CHARS)
  )

  return {
    normVersion: HIGHLIGHT_ANCHOR_NORM_VERSION,
    quote: {
      exact,
      prefix,
      suffix
    },
    position: {
      start,
      end
    },
    xpath: {
      startContainer: startContainerPath,
      startOffset: Math.max(0, Math.trunc(range.startOffset)),
      endContainer: endContainerPath,
      endOffset: Math.max(0, Math.trunc(range.endOffset))
    }
  }
}

function isNonNegativeSafeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

/**
 * 跨边界清洗原位锚点（无 Zod，供 content/scripting/core 使用）：
 * - 强制执行 `prefix` / `suffix` ≤ 64 字符封顶（prefix 取末尾 64，suffix 取开头 64）
 * - 强制执行 `exact` ≤ 10,000 字符、`xpath` ≤ 2,048 字符
 * - 自动剥离任何多余键（含禁止的 `textFragment`）
 */
export function sanitizeHighlightAnchor(value: unknown): HighlightAnchor | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined
  }
  const raw = value as Record<string, unknown>
  const normVersion = raw.normVersion
  if (typeof normVersion !== 'number' || !Number.isInteger(normVersion) || normVersion < 1) {
    return undefined
  }

  const quoteRaw = raw.quote
  const posRaw = raw.position
  const xpathRaw = raw.xpath
  if (
    !quoteRaw ||
    typeof quoteRaw !== 'object' ||
    Array.isArray(quoteRaw) ||
    !posRaw ||
    typeof posRaw !== 'object' ||
    Array.isArray(posRaw) ||
    !xpathRaw ||
    typeof xpathRaw !== 'object' ||
    Array.isArray(xpathRaw)
  ) {
    return undefined
  }

  const q = quoteRaw as Record<string, unknown>
  const p = posRaw as Record<string, unknown>
  const x = xpathRaw as Record<string, unknown>

  if (typeof q.exact !== 'string' || typeof q.prefix !== 'string' || typeof q.suffix !== 'string') {
    return undefined
  }
  const exact = q.exact.slice(0, HIGHLIGHT_ANCHOR_EXACT_MAX_CHARS)
  if (exact.length === 0) {
    return undefined
  }
  // prefix 保留紧邻选区的末尾 64 字符；suffix 保留紧邻选区的开头 64 字符
  const prefix =
    q.prefix.length > HIGHLIGHT_ANCHOR_CONTEXT_MAX_CHARS
      ? q.prefix.slice(-HIGHLIGHT_ANCHOR_CONTEXT_MAX_CHARS)
      : q.prefix
  const suffix = q.suffix.slice(0, HIGHLIGHT_ANCHOR_CONTEXT_MAX_CHARS)

  if (!isNonNegativeSafeInt(p.start) || !isNonNegativeSafeInt(p.end) || p.end < p.start) {
    return undefined
  }

  if (
    typeof x.startContainer !== 'string' ||
    typeof x.endContainer !== 'string' ||
    x.startContainer.length === 0 ||
    x.endContainer.length === 0 ||
    x.startContainer.length > HIGHLIGHT_ANCHOR_XPATH_MAX_LENGTH ||
    x.endContainer.length > HIGHLIGHT_ANCHOR_XPATH_MAX_LENGTH ||
    !isNonNegativeSafeInt(x.startOffset) ||
    !isNonNegativeSafeInt(x.endOffset)
  ) {
    return undefined
  }

  return {
    normVersion,
    quote: { exact, prefix, suffix },
    position: { start: p.start, end: p.end },
    xpath: {
      startContainer: x.startContainer,
      startOffset: x.startOffset,
      endContainer: x.endContainer,
      endOffset: x.endOffset
    }
  }
}
