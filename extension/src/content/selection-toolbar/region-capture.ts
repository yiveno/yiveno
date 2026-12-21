/**
 * 框选浮层：全屏拖拽框 → 提取文本 → 交回调用方保存。
 * Esc / wheel / resize / 过小矩形 → 取消（无消息、无保存）。
 * UI 挂 Shadow DOM 宿主隔离（AUD-18）；操作提示 aria-live 播报开始/取消/完成。
 */

import accentCss from '@yiveno/design-tokens/css/accent.css?raw'
import brandCss from '@yiveno/design-tokens/css/brand.css?raw'
import darkCss from '@yiveno/design-tokens/css/dark.css?raw'
import semanticColorsCss from '@yiveno/design-tokens/css/semantic-colors.css?raw'

import {
  collapseNodeWhitespace,
  extractRegionText,
  type RegionClientRect,
  type RegionImageAltCandidate,
  type RegionTextNodeCandidate
} from '@/core/capture/region-text-extraction'
import {
  SELECTION_MISSING_IMAGE_URL,
  resolveHtmlImageUrl
} from '@/core/capture/selection-dom-to-markdown'
import { normalizeTextExcerptSelection } from '@/core/capture/text-excerpt-selection'
import { resolveEffectiveColorScheme, type ColorModePreference } from '@/core/settings/color-mode'
import uiUtilitiesCss from '@yiveno/design-tokens/css/ui-utilities.css?raw'
import {
  adoptShadowCss,
  closeContentPopoverHost,
  openContentPopoverHost
} from '@/content/selection-toolbar/adopt-shadow-styles'
import regionCaptureComponentCss from '@/content/selection-toolbar/region-capture.css?raw'
import { scopeDesignTokensToShadowHost } from '@/content/selection-toolbar/selection-toolbar-shadow-styles'
import { applyColorSchemeToElement } from '@/ui/color-mode/apply-color-scheme'
import { contentScriptT as t } from '@/infrastructure/i18n/content-script-i18n'

const REGION_HOST_ID = 'yiveno-region-capture-host'
const MIN_RECT_CSS_PX = 8
const SKIP_ANCESTOR_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE'])

/** 组装 Shadow 内样式（token 作用域改写 + 组件 CSS）。 */
export function getRegionCaptureStyles(): string {
  return [
    scopeDesignTokensToShadowHost(brandCss),
    scopeDesignTokensToShadowHost(semanticColorsCss),
    scopeDesignTokensToShadowHost(darkCss),
    scopeDesignTokensToShadowHost(accentCss),
    uiUtilitiesCss,
    regionCaptureComponentCss
  ].join('\n')
}

/** 组件 CSS 导出供契约测试（stylelint 覆盖同文件 region-capture.css）。 */
export const REGION_CAPTURE_COMPONENT_CSS = regionCaptureComponentCss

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
  frame: HTMLElement
  hint: HTMLElement
  live: HTMLElement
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
    const rect = img.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) {
      continue
    }
    const resolved = resolveHtmlImageUrl(img, window.location.href)
    images.push({
      alt: img.getAttribute('alt') ?? '',
      rect: { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      imageUrl: resolved ?? SELECTION_MISSING_IMAGE_URL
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

/**
 * 更新遮罩洞口与描边框。
 * 遮罩：全视口 + clip-path evenodd 挖洞（不改 width/height，避每帧布局）。
 * 描边：translate 定位 + 显式宽高（1px 边不缩放，几何与旧 box-shadow 洞口一致）。
 */
function updateMaskHole(
  mask: HTMLElement,
  frame: HTMLElement,
  rect: { x: number; y: number; width: number; height: number } | null
): void {
  if (!rect || rect.width <= 0 || rect.height <= 0) {
    mask.style.clipPath = 'none'
    frame.style.width = '0'
    frame.style.height = '0'
    frame.style.transform = 'translate3d(0, 0, 0)'
    frame.style.opacity = '0'
    return
  }
  const { x, y, width, height } = rect
  const x2 = x + width
  const y2 = y + height
  // evenodd：外矩形（视口）减内矩形（选区）
  mask.style.clipPath = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${x}px ${y}px, ${x}px ${y2}px, ${x2}px ${y2}px, ${x2}px ${y}px, ${x}px ${y}px)`
  frame.style.width = `${width}px`
  frame.style.height = `${height}px`
  frame.style.transform = `translate3d(${x}px, ${y}px, 0)`
  frame.style.opacity = '1'
}

function announceLive(live: HTMLElement, message: string): void {
  // 先清空再写入，确保重复播报仍触发
  live.textContent = ''
  live.textContent = message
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
  if (outcome.status === 'cancelled') {
    try {
      announceLive(session.live, t('region_capture_status_cancelled'))
    } catch {
      announceLive(session.live, 'Region capture cancelled')
    }
  } else if (outcome.status === 'empty') {
    try {
      announceLive(session.live, t('region_capture_empty'))
    } catch {
      announceLive(session.live, 'No text to save in that region')
    }
  } else {
    try {
      announceLive(session.live, t('region_capture_status_done'))
    } catch {
      announceLive(session.live, 'Region capture complete')
    }
  }
  // 短延时让读屏吃到 live 文案再拆 DOM
  window.setTimeout(() => {
    closeContentPopoverHost(session.host)
    session.host.remove()
  }, 0)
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
    const prefersDark =
      typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)').matches : false
    applyColorSchemeToElement(
      host,
      resolveEffectiveColorScheme(options?.colorModePreference ?? 'system', prefersDark)
    )

    const shadow = host.attachShadow({ mode: 'open' })
    adoptShadowCss(shadow, getRegionCaptureStyles())

    const live = document.createElement('div')
    live.className = 'region-capture__live ui-visually-hidden'
    live.setAttribute('role', 'status')
    live.setAttribute('aria-live', 'polite')
    live.setAttribute('aria-atomic', 'true')

    const hint = document.createElement('div')
    hint.className = 'region-capture__hint'
    try {
      hint.textContent = t('region_capture_hint')
    } catch {
      hint.textContent = 'Drag to frame what to save. Esc to cancel.'
    }

    const mask = document.createElement('div')
    mask.className = 'region-capture__mask'

    const frame = document.createElement('div')
    frame.className = 'region-capture__frame'
    frame.setAttribute('aria-hidden', 'true')
    frame.style.opacity = '0'

    shadow.append(live, hint, mask, frame)
    document.documentElement.append(host)
    openContentPopoverHost(host)

    try {
      announceLive(live, t('region_capture_status_started'))
    } catch {
      announceLive(live, 'Region capture started')
    }

    const session: ActiveSession = {
      host,
      mask,
      frame,
      hint,
      live,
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
      updateMaskHole(mask, frame, session.currentRect)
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
      updateMaskHole(mask, frame, session.currentRect)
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
