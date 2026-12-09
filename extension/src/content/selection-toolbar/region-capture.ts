/**
 * 框选浮层：全屏拖拽框 → 提取文本 → 交回调用方保存。
 * Esc / wheel / resize / 过小矩形 → 取消（无消息、无保存）。
 */

import {
  collapseNodeWhitespace,
  extractRegionText,
  type RegionClientRect,
  type RegionImageAltCandidate,
  type RegionTextNodeCandidate
} from '@/core/capture/region-text-extraction'
import { normalizeTextExcerptSelection } from '@/core/capture/text-excerpt-selection'
import { resolveEffectiveColorScheme, type ColorModePreference } from '@/core/settings/color-mode'
import { applyColorSchemeToElement } from '@/infrastructure/ui/color-mode/apply-color-scheme'
import { contentScriptT as t } from '@/infrastructure/i18n/content-script-i18n'

const REGION_HOST_ID = 'yiveno-region-capture-host'
const MIN_RECT_CSS_PX = 8
const SKIP_ANCESTOR_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'])

/**
 * 框选 Light DOM 色 token（浅色 = brand Roles；深色 = 扩展 dark.css 同值）。
 * 宿主页无扩展 CSS，须注入后再用 var()。
 * 深浅吃 host 上 `data-color-scheme`（与扩展单点判定一致；与宿主页主题无关）。
 */
export const REGION_CAPTURE_TOKEN_STYLE = `
#yiveno-region-capture-host {
  --overlay-scrim: rgb(0 0 0 / 45%);
  --surface-inverse: rgba(20, 24, 22, 0.88);
  --on-surface-inverse: #f4f7f5;
  --border-on-inverse: rgba(244, 247, 245, 0.85);
}
#yiveno-region-capture-host[data-color-scheme='dark'] {
  --overlay-scrim: rgb(0 0 0 / 55%);
  --surface-inverse: rgba(28, 36, 32, 0.92);
  --on-surface-inverse: #e8efe9;
  --border-on-inverse: rgba(232, 239, 233, 0.75);
}
`

function injectRegionCaptureTokens(host: HTMLElement): void {
  const style = document.createElement('style')
  style.setAttribute('data-yiveno-region-capture-tokens', '1')
  style.textContent = REGION_CAPTURE_TOKEN_STYLE
  host.prepend(style)
}

export type RegionCaptureGeometry = {
  rect: { x: number; y: number; width: number; height: number }
  viewport: { width: number; height: number }
  devicePixelRatio: number
}

export type RegionCaptureExtracted = {
  selectedText: string
  contextBefore?: string
  contextAfter?: string
  regionCapture: RegionCaptureGeometry
}

export type RegionCaptureOutcome =
  | { status: 'saved'; extracted: RegionCaptureExtracted }
  | { status: 'empty' }
  | { status: 'cancelled' }

type ActiveSession = {
  host: HTMLElement
  mask: HTMLElement
  hint: HTMLElement
  resolve: (outcome: RegionCaptureOutcome) => void
  pointerId: number | null
  startX: number
  startY: number
  currentRect: { x: number; y: number; width: number; height: number } | null
}

let activeSession: ActiveSession | null = null

function hasSkipAncestor(node: Node): boolean {
  let current: Node | null = node.parentNode
  while (current && current !== document.documentElement) {
    if (current instanceof HTMLElement && SKIP_ANCESTOR_TAGS.has(current.tagName)) {
      return true
    }
    current = current.parentNode
  }
  return false
}

function clientRectsOfTextNode(textNode: Text): RegionClientRect[] {
  const range = document.createRange()
  range.selectNodeContents(textNode)
  const rects = Array.from(range.getClientRects())
  range.detach()
  return rects
    .filter(r => r.width > 0 && r.height > 0)
    .map(r => ({ left: r.left, top: r.top, width: r.width, height: r.height }))
}

/**
 * 从 DOM 提取框内文本（TreeWalker + img alt）；结果过 normalizeTextExcerptSelection。
 */
export function extractTextFromRegionBox(region: {
  x: number
  y: number
  width: number
  height: number
}): ReturnType<typeof normalizeTextExcerptSelection> {
  const textNodes: RegionTextNodeCandidate[] = []
  const documentTextNodes: { documentOrder: number; text: string }[] = []
  let order = 0

  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  let node = walker.nextNode()
  while (node) {
    const textNode = node as Text
    if (!hasSkipAncestor(textNode)) {
      const collapsed = collapseNodeWhitespace(textNode.nodeValue ?? '')
      if (collapsed) {
        const fragments = clientRectsOfTextNode(textNode)
        documentTextNodes.push({ documentOrder: order, text: collapsed })
        if (fragments.length > 0) {
          textNodes.push({
            documentOrder: order,
            text: collapsed,
            fragments
          })
        }
        order += 1
      }
    }
    node = walker.nextNode()
  }

  const images: RegionImageAltCandidate[] = []
  for (const img of Array.from(document.body.querySelectorAll('img'))) {
    const alt = img.getAttribute('alt') ?? ''
    if (!alt.trim()) {
      continue
    }
    const rect = img.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) {
      continue
    }
    images.push({
      alt,
      rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
    })
  }

  const extracted = extractRegionText({
    region,
    textNodes,
    documentTextNodes,
    images
  })
  if (!extracted) {
    return null
  }
  return normalizeTextExcerptSelection(extracted)
}

/**
 * 可测：判定矩形是否视为取消（宽或高 < 8 CSS px）。
 */
export function isRegionRectTooSmall(rect: { width: number; height: number }): boolean {
  return rect.width < MIN_RECT_CSS_PX || rect.height < MIN_RECT_CSS_PX
}

/**
 * 可测：规范化拖拽起终点为正向矩形。
 */
export function normalizeDragRect(
  startX: number,
  startY: number,
  endX: number,
  endY: number
): { x: number; y: number; width: number; height: number } {
  const x = Math.min(startX, endX)
  const y = Math.min(startY, endY)
  return {
    x,
    y,
    width: Math.abs(endX - startX),
    height: Math.abs(endY - startY)
  }
}

function updateMaskHole(
  mask: HTMLElement,
  rect: { x: number; y: number; width: number; height: number } | null
): void {
  if (!rect || rect.width <= 0 || rect.height <= 0) {
    mask.style.boxShadow = '0 0 0 9999px var(--overlay-scrim)'
    mask.style.left = '0'
    mask.style.top = '0'
    mask.style.width = '0'
    mask.style.height = '0'
    return
  }
  mask.style.left = `${rect.x}px`
  mask.style.top = `${rect.y}px`
  mask.style.width = `${rect.width}px`
  mask.style.height = `${rect.height}px`
  mask.style.boxShadow = '0 0 0 9999px var(--overlay-scrim)'
}

function teardownSession(outcome: RegionCaptureOutcome): void {
  const session = activeSession
  if (!session) {
    return
  }
  activeSession = null
  window.removeEventListener('keydown', sessionKeydown, true)
  window.removeEventListener('wheel', sessionCancelOnWheel, true)
  window.removeEventListener('resize', sessionCancelOnResize, true)
  session.host.remove()
  session.resolve(outcome)
}

function sessionKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    teardownSession({ status: 'cancelled' })
  }
}

function sessionCancelOnWheel(event: Event): void {
  event.preventDefault()
  teardownSession({ status: 'cancelled' })
}

function sessionCancelOnResize(): void {
  teardownSession({ status: 'cancelled' })
}

/**
 * 挂载框选浮层；完成后 resolve outcome。
 * 若已有会话，先取消旧会话。
 */
export function startRegionCaptureOverlay(options?: {
  colorModePreference?: ColorModePreference
}): Promise<RegionCaptureOutcome> {
  if (activeSession) {
    teardownSession({ status: 'cancelled' })
  }

  return new Promise(resolve => {
    const host = document.createElement('div')
    host.id = REGION_HOST_ID
    host.setAttribute('data-yiveno-region-capture', '1')
    Object.assign(host.style, {
      position: 'fixed',
      inset: '0',
      zIndex: '2147483647',
      pointerEvents: 'auto',
      cursor: 'crosshair',
      userSelect: 'none'
    } as CSSStyleDeclaration)
    const prefersDark =
      typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)').matches : false
    applyColorSchemeToElement(
      host,
      resolveEffectiveColorScheme(options?.colorModePreference ?? 'system', prefersDark)
    )
    injectRegionCaptureTokens(host)

    const hint = document.createElement('div')
    Object.assign(hint.style, {
      position: 'fixed',
      top: '16px',
      left: '50%',
      transform: 'translateX(-50%)',
      zIndex: '1',
      padding: '8px 14px',
      borderRadius: '999px',
      background: 'var(--surface-inverse)',
      color: 'var(--on-surface-inverse)',
      font: '600 13px/1.3 ui-sans-serif, system-ui, sans-serif',
      pointerEvents: 'none',
      whiteSpace: 'nowrap'
    } as CSSStyleDeclaration)
    try {
      hint.textContent = t('region_capture_hint')
    } catch {
      hint.textContent = 'Drag to frame what to save. Esc to cancel.'
    }

    const mask = document.createElement('div')
    Object.assign(mask.style, {
      position: 'fixed',
      left: '0',
      top: '0',
      width: '0',
      height: '0',
      boxShadow: '0 0 0 9999px var(--overlay-scrim)',
      border: '1px solid var(--border-on-inverse)',
      pointerEvents: 'none',
      boxSizing: 'border-box'
    } as CSSStyleDeclaration)

    host.append(hint, mask)
    document.documentElement.append(host)

    const session: ActiveSession = {
      host,
      mask,
      hint,
      resolve,
      pointerId: null,
      startX: 0,
      startY: 0,
      currentRect: null
    }
    activeSession = session

    window.addEventListener('keydown', sessionKeydown, true)
    window.addEventListener('wheel', sessionCancelOnWheel, { capture: true, passive: false })
    window.addEventListener('resize', sessionCancelOnResize, true)

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      session.pointerId = event.pointerId
      session.startX = event.clientX
      session.startY = event.clientY
      session.currentRect = normalizeDragRect(
        session.startX,
        session.startY,
        event.clientX,
        event.clientY
      )
      updateMaskHole(mask, session.currentRect)
      host.setPointerCapture(event.pointerId)
    }

    const onPointerMove = (event: PointerEvent) => {
      if (session.pointerId !== event.pointerId) {
        return
      }
      event.preventDefault()
      session.currentRect = normalizeDragRect(
        session.startX,
        session.startY,
        event.clientX,
        event.clientY
      )
      updateMaskHole(mask, session.currentRect)
    }

    const onPointerUp = (event: PointerEvent) => {
      if (session.pointerId !== event.pointerId) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      try {
        host.releasePointerCapture(event.pointerId)
      } catch {
        // ignore
      }
      session.pointerId = null
      const rect = normalizeDragRect(session.startX, session.startY, event.clientX, event.clientY)
      if (isRegionRectTooSmall(rect)) {
        teardownSession({ status: 'cancelled' })
        return
      }

      // 先提取再隐藏浮层
      const normalized = extractTextFromRegionBox(rect)
      if (!normalized) {
        teardownSession({ status: 'empty' })
        return
      }

      const geometry: RegionCaptureGeometry = {
        rect,
        viewport: { width: window.innerWidth, height: window.innerHeight },
        devicePixelRatio: window.devicePixelRatio || 1
      }
      teardownSession({
        status: 'saved',
        extracted: {
          selectedText: normalized.selectedText,
          ...(normalized.contextBefore ? { contextBefore: normalized.contextBefore } : {}),
          ...(normalized.contextAfter ? { contextAfter: normalized.contextAfter } : {}),
          regionCapture: geometry
        }
      })
    }

    host.addEventListener('pointerdown', onPointerDown)
    host.addEventListener('pointermove', onPointerMove)
    host.addEventListener('pointerup', onPointerUp)
    host.addEventListener('pointercancel', () => {
      teardownSession({ status: 'cancelled' })
    })
  })
}
