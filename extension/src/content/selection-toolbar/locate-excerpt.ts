import { locateExcerptInRawText } from '@/core/locate/locate-excerpt-text'

export const LOCATE_EXCERPT_HIGHLIGHT_NAME = 'yiveno-locate-excerpt'
export const LOCATE_EXCERPT_STYLE_ID = 'yiveno-locate-excerpt-style'

export const DEFAULT_LOCATE_MAX_WAIT_MS = 6000
export const DEFAULT_LOCATE_MAX_ATTEMPTS = 20
export const DEFAULT_LOCATE_RETRY_INTERVAL_MS = 300
export const DEFAULT_LOCATE_MUTATION_DEBOUNCE_MS = 120

export interface LocateExcerptOptions {
  readonly selectedText: string
  readonly contextBefore?: string
  readonly contextAfter?: string
  readonly doc?: Document
  readonly win?: Window
  readonly maxWaitMs?: number
  readonly maxAttempts?: number
  readonly retryIntervalMs?: number
  readonly mutationDebounceMs?: number
  readonly onNotFound?: () => void
}

export interface LocateExcerptResult {
  readonly found: boolean
  readonly matchCount: number
  readonly attempts: number
}

interface TextSegment {
  readonly node: Text
  readonly start: number
  readonly end: number
}

const SKIP_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'TEMPLATE',
  'TEXTAREA',
  'INPUT',
  'SELECT',
  'IFRAME',
  'SVG',
  'CANVAS',
  'HEAD'
])

const BLOCK_TAGS = new Set([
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
  'HGROUP',
  'HR',
  'LI',
  'MAIN',
  'NAV',
  'OL',
  'P',
  'PRE',
  'SECTION',
  'TABLE',
  'TBODY',
  'TD',
  'TFOOT',
  'TH',
  'THEAD',
  'TR',
  'UL'
])

const LOCATE_HIGHLIGHT_CSS = `::highlight(${LOCATE_EXCERPT_HIGHLIGHT_NAME}) {
  background-color: rgba(250, 204, 21, 0.44);
  color: inherit;
}
@media (prefers-color-scheme: dark) {
  ::highlight(${LOCATE_EXCERPT_HIGHLIGHT_NAME}) {
    background-color: rgba(250, 204, 21, 0.36);
    color: inherit;
  }
}
`

let activeGeneration = 0
let activeCleanupWait: (() => void) | null = null
let activeCleanupDismiss: (() => void) | null = null

function getCssHighlightRegistry(): {
  set: (name: string, h: unknown) => void
  delete: (name: string) => boolean
} | null {
  const cssObj = (
    globalThis as {
      CSS?: {
        highlights?: { set: (name: string, h: unknown) => void; delete: (name: string) => boolean }
      }
    }
  ).CSS
  if (!cssObj?.highlights) return null
  return cssObj.highlights
}

function getHighlightCtor(): (new (...ranges: AbstractRange[]) => unknown) | null {
  const ctor = (globalThis as { Highlight?: new (...ranges: AbstractRange[]) => unknown }).Highlight
  return typeof ctor === 'function' ? ctor : null
}

function ensureLocateHighlightStyle(doc: Document): void {
  if (doc.getElementById(LOCATE_EXCERPT_STYLE_ID)) return
  const style = doc.createElement('style')
  style.id = LOCATE_EXCERPT_STYLE_ID
  style.textContent = LOCATE_HIGHLIGHT_CSS
  const container = doc.head ?? doc.documentElement
  container?.appendChild(style)
}

function isHiddenOrSkippedElement(el: Element, root: Node): boolean {
  let cursor: Element | null = el
  while (cursor && cursor !== root) {
    if (SKIP_TAGS.has(cursor.tagName)) return true
    if (cursor.hasAttribute('hidden')) return true
    if (cursor.getAttribute('aria-hidden') === 'true') return true
    if (cursor.hasAttribute('data-yiveno-host')) return true
    if (cursor.id && cursor.id.startsWith('yiveno-')) return true
    if (cursor instanceof HTMLElement) {
      if (cursor.style.display === 'none' || cursor.style.visibility === 'hidden') {
        return true
      }
    }
    cursor = cursor.parentElement
  }
  return false
}

function findClosestBlockAncestor(node: Text, root: Node): Element | null {
  let cursor: Element | null = node.parentElement
  while (cursor && cursor !== root) {
    if (BLOCK_TAGS.has(cursor.tagName)) return cursor
    cursor = cursor.parentElement
  }
  return null
}

function collectVisibleTextSegments(doc: Document): { rawText: string; segments: TextSegment[] } {
  const root = doc.body ?? doc.documentElement
  if (!root) return { rawText: '', segments: [] }

  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const segments: TextSegment[] = []
  const chunks: string[] = []
  let offset = 0
  let prevBlock: Element | null = null

  let current = walker.nextNode()
  while (current) {
    const textNode = current as Text
    const value = textNode.data
    const parent = textNode.parentElement
    if (value.length > 0 && parent && !isHiddenOrSkippedElement(parent, root)) {
      const currentBlock = findClosestBlockAncestor(textNode, root)
      if (segments.length > 0 && currentBlock !== prevBlock) {
        chunks.push(' ')
        offset += 1
      }
      const start = offset
      const end = start + value.length
      segments.push({ node: textNode, start, end })
      chunks.push(value)
      offset = end
      prevBlock = currentBlock
    }
    current = walker.nextNode()
  }

  return { rawText: chunks.join(''), segments }
}

function buildRangeFromRawOffsets(
  doc: Document,
  segments: readonly TextSegment[],
  rawStart: number,
  rawEnd: number
): Range | null {
  if (segments.length === 0 || rawEnd <= rawStart) return null

  let startSeg: TextSegment | null = null
  for (const seg of segments) {
    if (rawStart < seg.end) {
      startSeg = seg
      break
    }
  }
  if (!startSeg) return null

  let endSeg: TextSegment | null = null
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    const seg = segments[i]!
    if (rawEnd > seg.start) {
      endSeg = seg
      break
    }
  }
  if (!endSeg) return null

  const startOffset = Math.max(0, Math.min(startSeg.node.data.length, rawStart - startSeg.start))
  const endOffset = Math.max(0, Math.min(endSeg.node.data.length, rawEnd - endSeg.start))

  const range = doc.createRange()
  range.setStart(startSeg.node, startOffset)
  range.setEnd(endSeg.node, endOffset)
  return range
}

function scrollRangeIntoView(range: Range, win: Window): void {
  const rect =
    typeof range.getBoundingClientRect === 'function' ? range.getBoundingClientRect() : null
  if (rect && (rect.height > 0 || rect.width > 0) && typeof win.scrollTo === 'function') {
    const targetTop = Math.max(0, win.scrollY + rect.top - win.innerHeight / 2 + rect.height / 2)
    try {
      win.scrollTo({ top: targetTop, behavior: 'smooth' })
      return
    } catch {
      // Fallback to element scrollIntoView below.
    }
  }

  const anchor =
    range.startContainer.nodeType === Node.ELEMENT_NODE
      ? (range.startContainer as Element)
      : range.startContainer.parentElement
  if (anchor && typeof anchor.scrollIntoView === 'function') {
    anchor.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' })
  }
}

function applyHighlightAndScroll(range: Range, doc: Document, win: Window): void {
  ensureLocateHighlightStyle(doc)

  const registry = getCssHighlightRegistry()
  const HighlightCtor = getHighlightCtor()
  if (registry && HighlightCtor) {
    try {
      registry.set(LOCATE_EXCERPT_HIGHLIGHT_NAME, new HighlightCtor(range))
    } catch {
      // Ignore highlight registry errors in non-supporting environments.
    }
  }

  scrollRangeIntoView(range, win)

  activeCleanupDismiss?.()
  const onPointerDown = (): void => {
    clearLocateExcerptHighlight(doc)
  }
  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      clearLocateExcerptHighlight(doc)
    }
  }
  doc.addEventListener('pointerdown', onPointerDown, true)
  doc.addEventListener('keydown', onKeyDown, true)
  activeCleanupDismiss = () => {
    doc.removeEventListener('pointerdown', onPointerDown, true)
    doc.removeEventListener('keydown', onKeyDown, true)
    activeCleanupDismiss = null
  }
}

export function clearLocateExcerptHighlight(doc: Document = document): void {
  activeGeneration += 1
  activeCleanupWait?.()
  activeCleanupWait = null
  activeCleanupDismiss?.()
  activeCleanupDismiss = null

  const registry = getCssHighlightRegistry()
  if (registry) {
    try {
      registry.delete(LOCATE_EXCERPT_HIGHLIGHT_NAME)
    } catch {
      // Ignore cleanup errors.
    }
  }

  const styleEl = doc.getElementById(LOCATE_EXCERPT_STYLE_ID)
  if (styleEl && styleEl.parentNode) {
    styleEl.parentNode.removeChild(styleEl)
  }
}

function tryLocateOnce(
  doc: Document,
  win: Window,
  query: { selectedText: string; contextBefore?: string; contextAfter?: string }
): { found: boolean; matchCount: number } {
  const { rawText, segments } = collectVisibleTextSegments(doc)
  if (!rawText) return { found: false, matchCount: 0 }

  const match = locateExcerptInRawText(rawText, query)
  if (!match) return { found: false, matchCount: 0 }

  const range = buildRangeFromRawOffsets(doc, segments, match.rawStart, match.rawEnd)
  if (!range) return { found: false, matchCount: 0 }

  applyHighlightAndScroll(range, doc, win)
  return { found: true, matchCount: match.matchCount }
}

export function locateExcerptInPage(options: LocateExcerptOptions): Promise<LocateExcerptResult> {
  const doc = options.doc ?? document
  const win = options.win ?? window
  const maxWaitMs = options.maxWaitMs ?? DEFAULT_LOCATE_MAX_WAIT_MS
  const maxAttempts = options.maxAttempts ?? DEFAULT_LOCATE_MAX_ATTEMPTS
  const retryIntervalMs = options.retryIntervalMs ?? DEFAULT_LOCATE_RETRY_INTERVAL_MS
  const mutationDebounceMs = options.mutationDebounceMs ?? DEFAULT_LOCATE_MUTATION_DEBOUNCE_MS

  clearLocateExcerptHighlight(doc)
  const generation = activeGeneration

  const trimmed = options.selectedText.trim()
  if (!trimmed) {
    options.onNotFound?.()
    return Promise.resolve({ found: false, matchCount: 0, attempts: 0 })
  }

  const query = {
    selectedText: options.selectedText,
    ...(options.contextBefore ? { contextBefore: options.contextBefore } : {}),
    ...(options.contextAfter ? { contextAfter: options.contextAfter } : {})
  }

  let attempts = 1
  const initial = tryLocateOnce(doc, win, query)
  if (initial.found) {
    return Promise.resolve({ found: true, matchCount: initial.matchCount, attempts })
  }

  if (maxWaitMs <= 0 || maxAttempts <= 1) {
    options.onNotFound?.()
    return Promise.resolve({ found: false, matchCount: 0, attempts })
  }

  return new Promise<LocateExcerptResult>(resolve => {
    let settled = false
    let observer: MutationObserver | null = null
    let debounceTimer: ReturnType<typeof setTimeout> | null = null
    let intervalTimer: ReturnType<typeof setInterval> | null = null
    let deadlineTimer: ReturnType<typeof setTimeout> | null = null

    const cleanupWait = (): void => {
      if (observer) {
        observer.disconnect()
        observer = null
      }
      if (debounceTimer !== null) {
        clearTimeout(debounceTimer)
        debounceTimer = null
      }
      if (intervalTimer !== null) {
        clearInterval(intervalTimer)
        intervalTimer = null
      }
      if (deadlineTimer !== null) {
        clearTimeout(deadlineTimer)
        deadlineTimer = null
      }
      if (activeCleanupWait === cancelWait) {
        activeCleanupWait = null
      }
    }

    const finish = (result: LocateExcerptResult, notifyNotFound: boolean): void => {
      if (settled) return
      settled = true
      cleanupWait()
      if (notifyNotFound) {
        options.onNotFound?.()
      }
      resolve(result)
    }

    const cancelWait = (): void => {
      finish({ found: false, matchCount: 0, attempts }, false)
    }
    activeCleanupWait = cancelWait

    const runAttempt = (): void => {
      if (settled || generation !== activeGeneration) return
      attempts += 1
      const res = tryLocateOnce(doc, win, query)
      if (res.found) {
        finish({ found: true, matchCount: res.matchCount, attempts }, false)
        return
      }
      if (attempts >= maxAttempts) {
        finish({ found: false, matchCount: 0, attempts }, true)
      }
    }

    const root = doc.body ?? doc.documentElement
    if (root && typeof MutationObserver !== 'undefined') {
      observer = new MutationObserver(() => {
        if (settled || generation !== activeGeneration) return
        if (debounceTimer !== null) {
          clearTimeout(debounceTimer)
        }
        debounceTimer = setTimeout(() => {
          debounceTimer = null
          runAttempt()
        }, mutationDebounceMs)
      })
      observer.observe(root, { childList: true, subtree: true, characterData: true })
    }

    if (retryIntervalMs > 0) {
      intervalTimer = setInterval(() => {
        runAttempt()
      }, retryIntervalMs)
    }

    deadlineTimer = setTimeout(() => {
      finish({ found: false, matchCount: 0, attempts }, true)
    }, maxWaitMs)
  })
}
