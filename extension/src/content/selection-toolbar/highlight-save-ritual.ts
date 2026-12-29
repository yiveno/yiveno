/**
 * 划重点保存入账三幕微动画（Shadow DOM + popover Top Layer）。
 * 成功 gate：回响确认 pill 与持久高亮等 savePromise resolve 且飞抵/RM 完成态后才报成功。
 */
import {
  adoptShadowCss,
  closeContentPopoverHost,
  openContentPopoverHost
} from '@/content/selection-toolbar/adopt-shadow-styles'
import {
  HIGHLIGHT_SAVE_RITUAL_NAME,
  HIGHLIGHT_SAVE_RITUAL_PAGE_CSS,
  HIGHLIGHT_SAVE_RITUAL_SHADOW_CSS
} from '@/content/selection-toolbar/highlight-save-ritual-styles'
import {
  parseInterfaceAnimationPreference,
  resolveInterfaceAnimationEnabled,
  type InterfaceAnimationPreference
} from '@/core/settings/interface-animation'

export const HIGHLIGHT_SAVE_RITUAL_DURATION = Object.freeze({
  fast: 100,
  short: 150,
  panel: 200,
  medium: 250,
  slow: 300
})

export const HIGHLIGHT_SAVE_RITUAL_EASING = Object.freeze({
  standard: 'cubic-bezier(0.2, 0, 0, 1)',
  emphasized: 'cubic-bezier(0.16, 1, 0.3, 1)',
  decelerate: 'cubic-bezier(0, 0, 0.2, 1)'
})

export const HIGHLIGHT_SAVE_RITUAL_MAX_ACTIVE_SLIPS = 12
export const HIGHLIGHT_SAVE_RITUAL_ECHO_HOLD_MS = 2000

const PAGE_STYLE_ID = 'yiveno-highlight-save-ritual-page-style'

export type HighlightSaveRitualRect = {
  left: number
  top: number
  width: number
  height: number
  right: number
  bottom: number
}

export type HighlightSaveRitualPlayParams = {
  rects: Iterable<DOMRect | HighlightSaveRitualRect>
  text: string
  /** 真实保存；reject → 半途坠落，不演成功 */
  savePromise: Promise<unknown>
  /** 成功确认文案（save resolve 后调用，可区分 duplicate） */
  resolveConfirmMessage: () => string
  /** 连发计数文案（n≥2）；由调用方 t() 解析 */
  formatConfirmCount: (count: number) => string
  failMessage: string
  onCommitHighlight?: () => void
  onRevertHighlight?: () => void
}

export type HighlightSaveRitualPlayHandle = {
  succeed: () => void
  fail: () => void
}

export type HighlightSaveRitualController = {
  play: (params: HighlightSaveRitualPlayParams) => HighlightSaveRitualPlayHandle
  /** 保存时回响命中旧重点：关联小字；未命中不调用 */
  showAssociation: (message: string) => void
  /** 无几何可飞时的入账确认（仍不走 status toast） */
  showConfirm: (message: string) => void
  showFail: (message: string) => void
  setTheme: (theme: 'light' | 'dark') => void
  setInterfaceAnimationPreference: (preference: InterfaceAnimationPreference) => void
  destroy: () => void
  getActiveSlipCount: () => number
}

type RectEl = {
  box: HTMLElement
  blue: HTMLElement
  sage: HTMLElement
  soak: HTMLElement
  danger: HTMLElement
}

type SlipRecord = {
  cleanup: () => void
}

function supportsCustomHighlight(): boolean {
  return typeof CSS !== 'undefined' && 'highlights' in CSS && typeof Highlight === 'function'
}

export function normalizeHighlightSaveRitualRects(
  rawRects: Iterable<DOMRect | HighlightSaveRitualRect>
): HighlightSaveRitualRect[] {
  const out: HighlightSaveRitualRect[] = []
  for (const r of rawRects) {
    if (!r || r.width < 1 || r.height < 1) continue
    if (r.bottom < -4 || r.top > window.innerHeight + 4) continue
    out.push({
      left: r.left,
      top: r.top,
      width: r.width,
      height: r.height,
      right: r.right,
      bottom: r.bottom
    })
  }
  return out
}

function ensurePageHighlightStyle(doc: Document): void {
  if (doc.getElementById(PAGE_STYLE_ID)) return
  const style = doc.createElement('style')
  style.id = PAGE_STYLE_ID
  style.textContent = HIGHLIGHT_SAVE_RITUAL_PAGE_CSS
  doc.documentElement.appendChild(style)
}

/** 页级 Custom Highlight 池（零 DOM 侵入）。 */
const savedRanges: Range[] = []

export function commitHighlightSaveRitualRange(range: Range): void {
  if (!supportsCustomHighlight()) return
  ensurePageHighlightStyle(document)
  const exists = savedRanges.some(
    r =>
      r.startContainer === range.startContainer &&
      r.startOffset === range.startOffset &&
      r.endContainer === range.endContainer &&
      r.endOffset === range.endOffset
  )
  if (!exists) {
    savedRanges.push(range.cloneRange())
  }
  syncPersistentHighlights()
}

export function revertHighlightSaveRitualRange(range: Range): void {
  if (!supportsCustomHighlight()) return
  const idx = savedRanges.findIndex(
    r =>
      r.startContainer === range.startContainer &&
      r.startOffset === range.startOffset &&
      r.endContainer === range.endContainer &&
      r.endOffset === range.endOffset
  )
  if (idx >= 0) {
    savedRanges.splice(idx, 1)
    syncPersistentHighlights()
  }
}

function syncPersistentHighlights(): void {
  if (!supportsCustomHighlight()) return
  if (savedRanges.length === 0) {
    CSS.highlights.delete(HIGHLIGHT_SAVE_RITUAL_NAME)
    return
  }
  CSS.highlights.set(HIGHLIGHT_SAVE_RITUAL_NAME, new Highlight(...savedRanges))
}

export function clearHighlightSaveRitualRanges(): void {
  savedRanges.length = 0
  if (supportsCustomHighlight()) {
    CSS.highlights.delete(HIGHLIGHT_SAVE_RITUAL_NAME)
  }
}

function markAnimating(el: HTMLElement, props: string): void {
  el.style.willChange = props
}

function clearAnimating(el: HTMLElement): void {
  el.style.willChange = 'auto'
}

function runAnim(
  el: HTMLElement,
  keyframes: Keyframe[],
  opts: KeyframeAnimationOptions,
  willChangeProps = 'transform, opacity'
): Animation {
  markAnimating(el, willChangeProps)
  const a = el.animate(keyframes, { fill: 'forwards', ...opts })
  void a.finished.finally(() => {
    clearAnimating(el)
  })
  return a
}

let singleton: HighlightSaveRitualController | null = null

export function getHighlightSaveRitualController(options?: {
  theme?: 'light' | 'dark'
  doc?: Document
  interfaceAnimationPreference?: InterfaceAnimationPreference
}): HighlightSaveRitualController {
  if (singleton) {
    if (options?.theme) singleton.setTheme(options.theme)
    if (options?.interfaceAnimationPreference !== undefined) {
      singleton.setInterfaceAnimationPreference(options.interfaceAnimationPreference)
    }
    return singleton
  }
  singleton = createHighlightSaveRitualController(options)
  return singleton
}

export function destroyHighlightSaveRitualController(): void {
  singleton?.destroy()
  singleton = null
  clearHighlightSaveRitualRanges()
  document.getElementById(PAGE_STYLE_ID)?.remove()
}

/** 仅已挂载时同步主题；不创建单例、不注入 DOM。 */
export function setHighlightSaveRitualThemeIfMounted(theme: 'light' | 'dark'): void {
  singleton?.setTheme(theme)
}

/** 仅已挂载时同步界面动画偏好；不创建单例。 */
export function setHighlightSaveRitualInterfaceAnimationPreferenceIfMounted(
  preference: InterfaceAnimationPreference
): void {
  singleton?.setInterfaceAnimationPreference(preference)
}

export function createHighlightSaveRitualController(options?: {
  theme?: 'light' | 'dark'
  doc?: Document
  interfaceAnimationPreference?: InterfaceAnimationPreference
}): HighlightSaveRitualController {
  const doc = options?.doc ?? document
  const DURATION = HIGHLIGHT_SAVE_RITUAL_DURATION
  const EASING = HIGHLIGHT_SAVE_RITUAL_EASING

  let host: HTMLElement | null = null
  let shadow: ShadowRoot | null = null
  let layer: HTMLElement | null = null
  let dockPulseEl: HTMLElement | null = null
  let echoPillEl: HTMLElement | null = null
  let echoTextEl: HTMLElement | null = null
  let assocEl: HTMLElement | null = null

  let theme: 'light' | 'dark' = options?.theme ?? 'light'
  let interfaceAnimationPreference: InterfaceAnimationPreference =
    parseInterfaceAnimationPreference(options?.interfaceAnimationPreference)
  const activeSlips = new Set<SlipRecord>()
  let burstCount = 0
  let burstResetTimer: ReturnType<typeof setTimeout> | null = null
  let echoHoldTimer: ReturnType<typeof setTimeout> | null = null
  let assocHoldTimer: ReturnType<typeof setTimeout> | null = null
  let echoVisible = false
  let echoTone: 'sage' | 'danger' = 'sage'
  let echoAnim: Animation | null = null
  let assocAnim: Animation | null = null
  let assocVisible = false

  /** 动画关或系统减动效 → 走现有 reduced 分支（只变色不飞、仍等 savePromise）。 */
  function isReducedMotion(): boolean {
    const prefersReduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    return !resolveInterfaceAnimationEnabled(interfaceAnimationPreference, prefersReduced)
  }

  function ensureMounted(): void {
    if (host && host.isConnected) return
    ensurePageHighlightStyle(doc)
    host = doc.createElement('div')
    host.setAttribute('data-yiveno-highlight-save-ritual', '')
    host.setAttribute('aria-hidden', 'true')
    host.setAttribute('data-theme', theme)
    host.style.pointerEvents = 'none'

    shadow = host.attachShadow({ mode: 'open' })
    adoptShadowCss(shadow, HIGHLIGHT_SAVE_RITUAL_SHADOW_CSS, doc)

    layer = doc.createElement('div')
    layer.className = 'fx-layer'

    dockPulseEl = doc.createElement('div')
    dockPulseEl.className = 'fx-dock-pulse'

    const echoAnchor = doc.createElement('div')
    echoAnchor.className = 'fx-echo-anchor'

    echoPillEl = doc.createElement('div')
    echoPillEl.className = 'fx-echo-pill'
    echoPillEl.setAttribute('data-tone', 'sage')
    const dot = doc.createElement('span')
    dot.className = 'fx-echo-dot'
    echoTextEl = doc.createElement('span')
    echoPillEl.append(dot, echoTextEl)

    assocEl = doc.createElement('div')
    assocEl.className = 'fx-echo-assoc'
    assocEl.setAttribute('aria-hidden', 'true')

    echoAnchor.append(echoPillEl, assocEl)
    layer.append(dockPulseEl, echoAnchor)
    shadow.appendChild(layer)
    doc.documentElement.appendChild(host)
    openContentPopoverHost(host)
  }

  function scaledTimeout(fn: () => void, ms: number): ReturnType<typeof setTimeout> {
    return window.setTimeout(fn, ms)
  }

  function pulseDock(): void {
    if (!dockPulseEl || isReducedMotion()) return
    dockPulseEl.getAnimations().forEach(a => a.cancel())
    const aIn = runAnim(
      dockPulseEl,
      [
        { opacity: 0, transform: 'scaleY(0.55)' },
        { opacity: 0.9, transform: 'scaleY(1)' }
      ],
      { duration: DURATION.fast, easing: EASING.emphasized }
    )
    void aIn.finished
      .then(() => {
        if (!dockPulseEl) return
        runAnim(
          dockPulseEl,
          [
            { opacity: 0.9, transform: 'scaleY(1)' },
            { opacity: 0, transform: 'scaleY(0.8)' }
          ],
          { duration: DURATION.panel, easing: EASING.decelerate }
        )
      })
      .catch(() => {})
  }

  function showPill(message: string, tone: 'sage' | 'danger'): void {
    ensureMounted()
    if (!echoPillEl || !echoTextEl) return
    if (echoHoldTimer) {
      clearTimeout(echoHoldTimer)
      echoHoldTimer = null
    }
    if (echoAnim) {
      try {
        echoAnim.cancel()
      } catch {
        // ignore
      }
      echoAnim = null
    }

    const reduced = isReducedMotion()
    echoPillEl.setAttribute('data-tone', tone)
    echoTextEl.textContent = message

    if (echoVisible && echoTone === tone) {
      // 连发原地刷新：不叠条
      echoAnim = runAnim(
        echoPillEl,
        [
          { opacity: 0.72, transform: 'translate3d(0, 0, 0)' },
          { opacity: 1, transform: 'translate3d(0, 0, 0)' }
        ],
        { duration: DURATION.fast, easing: EASING.standard }
      )
    } else {
      echoVisible = true
      echoTone = tone
      echoAnim = runAnim(
        echoPillEl,
        reduced
          ? [
              { opacity: 0, transform: 'translate3d(0, 0, 0)' },
              { opacity: 1, transform: 'translate3d(0, 0, 0)' }
            ]
          : [
              { opacity: 0, transform: 'translate3d(6px, 0, 0)' },
              { opacity: 1, transform: 'translate3d(0, 0, 0)' }
            ],
        {
          duration: reduced ? DURATION.fast : DURATION.panel,
          easing: reduced ? EASING.standard : EASING.emphasized
        }
      )
    }

    echoHoldTimer = scaledTimeout(() => {
      echoHoldTimer = null
      if (!echoPillEl) return
      const reducedNow = isReducedMotion()
      echoAnim = runAnim(
        echoPillEl,
        reducedNow
          ? [
              { opacity: 1, transform: 'translate3d(0, 0, 0)' },
              { opacity: 0, transform: 'translate3d(0, 0, 0)' }
            ]
          : [
              { opacity: 1, transform: 'translate3d(0, 0, 0)' },
              { opacity: 0, transform: 'translate3d(4px, 0, 0)' }
            ],
        {
          duration: reducedNow ? DURATION.short : DURATION.slow,
          easing: EASING.decelerate
        }
      )
      void echoAnim.finished
        .then(() => {
          echoVisible = false
          burstCount = 0
        })
        .catch(() => {})
    }, HIGHLIGHT_SAVE_RITUAL_ECHO_HOLD_MS)
  }

  function showAssociation(message: string): void {
    const line = message.replace(/\s+/g, ' ').trim()
    if (!line) return
    ensureMounted()
    if (!assocEl) return
    if (assocHoldTimer) {
      clearTimeout(assocHoldTimer)
      assocHoldTimer = null
    }
    if (assocAnim) {
      try {
        assocAnim.cancel()
      } catch {
        // ignore
      }
      assocAnim = null
    }

    const reduced = isReducedMotion()
    assocEl.textContent = line

    if (assocVisible) {
      assocAnim = runAnim(
        assocEl,
        [
          { opacity: 0.7, transform: 'translate3d(0, 0, 0)' },
          { opacity: 1, transform: 'translate3d(0, 0, 0)' }
        ],
        { duration: DURATION.fast, easing: EASING.standard }
      )
    } else {
      assocVisible = true
      assocAnim = runAnim(
        assocEl,
        reduced
          ? [
              { opacity: 0, transform: 'translate3d(0, 0, 0)' },
              { opacity: 1, transform: 'translate3d(0, 0, 0)' }
            ]
          : [
              { opacity: 0, transform: 'translate3d(4px, 0, 0)' },
              { opacity: 1, transform: 'translate3d(0, 0, 0)' }
            ],
        {
          duration: reduced ? DURATION.fast : DURATION.panel,
          easing: reduced ? EASING.standard : EASING.emphasized
        }
      )
    }

    assocHoldTimer = scaledTimeout(() => {
      assocHoldTimer = null
      if (!assocEl) return
      const reducedNow = isReducedMotion()
      assocAnim = runAnim(
        assocEl,
        reducedNow
          ? [
              { opacity: 1, transform: 'translate3d(0, 0, 0)' },
              { opacity: 0, transform: 'translate3d(0, 0, 0)' }
            ]
          : [
              { opacity: 1, transform: 'translate3d(0, 0, 0)' },
              { opacity: 0, transform: 'translate3d(3px, 0, 0)' }
            ],
        {
          duration: reducedNow ? DURATION.short : DURATION.slow,
          easing: EASING.decelerate
        }
      )
      void assocAnim.finished
        .then(() => {
          assocVisible = false
        })
        .catch(() => {})
    }, HIGHLIGHT_SAVE_RITUAL_ECHO_HOLD_MS)
  }

  function play(params: HighlightSaveRitualPlayParams): HighlightSaveRitualPlayHandle {
    ensureMounted()
    if (!layer) {
      return { succeed() {}, fail() {} }
    }

    const rects = normalizeHighlightSaveRitualRects(params.rects)
    const snippet = (params.text || '').replace(/\s+/g, ' ').trim() || '…'
    const reduced = isReducedMotion()

    if (rects.length === 0) {
      return { succeed() {}, fail() {} }
    }

    if (activeSlips.size >= HIGHLIGHT_SAVE_RITUAL_MAX_ACTIVE_SLIPS) {
      const oldest = activeSlips.values().next().value
      oldest?.cleanup()
    }

    let outcome: 'pending' | 'succeeded' | 'failed' = 'pending'
    let saveResolved = false
    let visualReady = false
    let flightStarted = false
    let failDropped = false
    let disposed = false
    let committed = false

    const timers: Array<ReturnType<typeof setTimeout>> = []
    const schedule = (fn: () => void, ms: number) => {
      const id = scaledTimeout(fn, ms)
      timers.push(id)
      return id
    }

    const rectEls: RectEl[] = []
    for (const r of rects) {
      const box = doc.createElement('div')
      box.className = 'fx-rect'
      box.style.transform = `translate3d(${r.left}px, ${r.top - 1}px, 0)`
      box.style.width = `${r.width}px`
      box.style.height = `${r.height + 2}px`

      const blue = doc.createElement('div')
      blue.className = 'fx-rect__blue'
      const sage = doc.createElement('div')
      sage.className = 'fx-rect__sage'
      const soak = doc.createElement('div')
      soak.className = 'fx-rect__soak'
      const danger = doc.createElement('div')
      danger.className = 'fx-rect__danger'

      box.append(blue, sage, soak, danger)
      layer.appendChild(box)
      rectEls.push({ box, blue, sage, soak, danger })

      if (reduced) {
        runAnim(blue, [{ opacity: 1 }, { opacity: 0 }], {
          duration: DURATION.fast,
          easing: EASING.standard
        })
        runAnim(sage, [{ opacity: 0 }, { opacity: 1 }], {
          duration: DURATION.fast,
          easing: EASING.standard
        })
      } else {
        runAnim(blue, [{ opacity: 1 }, { opacity: 0 }], {
          duration: DURATION.fast,
          easing: EASING.standard
        })
        runAnim(
          sage,
          [
            { opacity: 0, transform: 'scaleX(0.985)' },
            { opacity: 1, transform: 'scaleX(1)' }
          ],
          { duration: DURATION.short, easing: EASING.emphasized }
        )
        runAnim(
          soak,
          [
            { opacity: 0, transform: 'scaleY(1.06)', offset: 0 },
            { opacity: 0.78, transform: 'scaleY(1.03)', offset: 0.42 },
            { opacity: 0, transform: 'scaleY(1)', offset: 1 }
          ],
          { duration: DURATION.medium, easing: EASING.decelerate }
        )
      }
    }

    function clearRectsAfterFade(): void {
      for (const item of rectEls) {
        item.box.remove()
      }
      rectEls.length = 0
    }

    function commitPersistentHighlight(): void {
      if (committed || outcome === 'failed') return
      committed = true
      params.onCommitHighlight?.()
      for (const item of rectEls) {
        runAnim(item.sage, [{ opacity: 1 }, { opacity: 0 }], {
          duration: DURATION.fast,
          easing: EASING.standard
        })
      }
      schedule(clearRectsAfterFade, DURATION.fast + 30)
    }

    function flashRectsFailure(): void {
      if (committed) {
        params.onRevertHighlight?.()
        committed = false
      }
      for (const item of rectEls) {
        item.sage.getAnimations().forEach(a => a.cancel())
        item.soak.getAnimations().forEach(a => a.cancel())
        runAnim(item.sage, [{ opacity: 0.8 }, { opacity: 0 }], {
          duration: DURATION.short,
          easing: EASING.standard
        })
        runAnim(
          item.danger,
          [
            { opacity: 0, offset: 0 },
            { opacity: 0.85, offset: 0.35 },
            { opacity: 0, offset: 1 }
          ],
          { duration: DURATION.panel, easing: EASING.decelerate }
        )
      }
      schedule(clearRectsAfterFade, DURATION.panel + 40)
    }

    function reportSuccess(): void {
      if (outcome !== 'pending') return
      if (!saveResolved || !visualReady) return
      outcome = 'succeeded'
      commitPersistentHighlight()
      if (!reduced) {
        pulseDock()
      }
      burstCount += 1
      if (burstResetTimer) clearTimeout(burstResetTimer)
      burstResetTimer = scaledTimeout(() => {
        burstCount = 0
      }, HIGHLIGHT_SAVE_RITUAL_ECHO_HOLD_MS + DURATION.slow)
      showPill(
        burstCount > 1 ? params.formatConfirmCount(burstCount) : params.resolveConfirmMessage(),
        'sage'
      )
    }

    function finishFail(): void {
      if (outcome === 'failed' && failDropped) return
      outcome = 'failed'
      flashRectsFailure()
      showPill(params.failMessage, 'danger')
    }

    // Reduced Motion：只变色不飞；仍等 savePromise
    if (reduced) {
      visualReady = true
      const finishSuccess = () => {
        saveResolved = true
        reportSuccess()
      }
      const handleFail = () => {
        if (outcome === 'failed') return
        finishFail()
      }

      void params.savePromise.then(
        () => schedule(finishSuccess, DURATION.fast),
        () => schedule(handleFail, DURATION.fast)
      )

      return {
        succeed: finishSuccess,
        fail: handleFail
      }
    }

    // ── 第二幕：微缩纸条抛物线飞右边缘中点 ──
    const firstRect = rects[0]!
    const slipWidthEstimate = Math.min(196, Math.max(92, snippet.length * 10 + 30))
    const startX = Math.max(
      12,
      Math.min(
        window.innerWidth - slipWidthEstimate - 16,
        firstRect.left + Math.min(firstRect.width * 0.22, 48)
      )
    )
    const startY = Math.max(44, firstRect.top - 10)

    const slipXEl = doc.createElement('div')
    slipXEl.className = 'fx-slip-x'
    slipXEl.style.transform = `translate3d(${startX}px, ${startY}px, 0)`

    const slipYEl = doc.createElement('div')
    slipYEl.className = 'fx-slip-y'

    const cardEl = doc.createElement('div')
    cardEl.className = 'fx-slip-card'

    const barEl = doc.createElement('span')
    barEl.className = 'fx-slip-bar'
    const textEl = doc.createElement('span')
    textEl.className = 'fx-slip-text'
    textEl.textContent = snippet

    const errOverlayEl = doc.createElement('div')
    errOverlayEl.className = 'fx-slip-error-overlay'
    const errBarEl = doc.createElement('span')
    errBarEl.className = 'fx-slip-bar'
    const errTextEl = doc.createElement('span')
    errTextEl.className = 'fx-slip-text'
    errTextEl.textContent = snippet
    errOverlayEl.append(errBarEl, errTextEl)

    cardEl.append(barEl, textEl, errOverlayEl)
    slipYEl.appendChild(cardEl)
    slipXEl.appendChild(slipYEl)
    layer.appendChild(slipXEl)

    const measuredWidth = cardEl.offsetWidth || slipWidthEstimate
    const measuredHeight = cardEl.offsetHeight || 26
    const targetX = window.innerWidth - measuredWidth - 6
    const targetY = window.innerHeight * 0.5
    const liftedCenterY = startY - 14 + measuredHeight * 0.5
    const dx = targetX - startX
    const dy = targetY - liftedCenterY

    const slotIndex = activeSlips.size
    const dist = Math.hypot(dx, dy)
    const arcLift = Math.max(26, Math.min(64, dist * 0.11)) + (slotIndex % 3) * 9
    const apexCenterY = Math.max(24, Math.min(liftedCenterY, targetY) - arcLift)
    const apexDy = apexCenterY - liftedCenterY

    const slipRecord: SlipRecord = {
      cleanup() {
        if (disposed) return
        disposed = true
        timers.forEach(id => clearTimeout(id))
        timers.length = 0
        slipXEl.remove()
        activeSlips.delete(slipRecord)
      }
    }
    activeSlips.add(slipRecord)

    let animX: Animation | null = null
    let animYAscent: Animation | null = null
    let animYDescent: Animation | null = null
    let animScale: Animation | null = null
    let animFade: Animation | null = null

    const animLift = runAnim(
      cardEl,
      [
        { opacity: 0, transform: 'translate3d(0, 6px, 0) scale(0.94)' },
        { opacity: 1, transform: 'translate3d(0, -14px, 0) scale(1)' }
      ],
      {
        delay: DURATION.fast,
        duration: DURATION.short,
        easing: EASING.emphasized
      }
    )

    function executeMidAirDrop(): void {
      if (failDropped || disposed) return
      failDropped = true
      outcome = 'failed'
      flashRectsFailure()

      const liveRect = cardEl.getBoundingClientRect()
      const liveOpacity = parseFloat(getComputedStyle(cardEl).opacity) || 0.92
      const naturalWidth = cardEl.offsetWidth || liveRect.width || 120
      const liveScale = Math.max(0.55, Math.min(1, liveRect.width / naturalWidth))

      ;[animLift, animX, animYAscent, animYDescent, animScale, animFade].forEach(a => {
        if (a) {
          try {
            a.cancel()
          } catch {
            // ignore
          }
        }
      })

      slipXEl.style.transform = `translate3d(${liveRect.left}px, ${liveRect.top}px, 0)`
      slipYEl.style.transform = 'translate3d(0, 0, 0)'
      cardEl.style.transformOrigin = 'top left'
      cardEl.style.opacity = String(Math.max(0.75, liveOpacity))

      runAnim(
        errOverlayEl,
        [{ opacity: 0 }, { opacity: 1 }],
        {
          duration: DURATION.fast,
          easing: EASING.standard
        },
        'opacity'
      )

      runAnim(
        cardEl,
        [
          { transform: `translate3d(0, 0, 0) scale(${liveScale}) rotate(0deg)` },
          {
            transform: `translate3d(10px, 54px, 0) scale(${(liveScale * 0.86).toFixed(3)}) rotate(5deg)`
          }
        ],
        {
          duration: DURATION.slow,
          easing: EASING.standard
        }
      )

      const dropFade = runAnim(
        cardEl,
        [{ opacity: Math.max(0.75, liveOpacity) }, { opacity: 0 }],
        {
          delay: DURATION.fast,
          duration: DURATION.panel,
          easing: EASING.decelerate
        },
        'opacity'
      )

      schedule(() => {
        showPill(params.failMessage, 'danger')
      }, DURATION.short)

      void dropFade.finished.finally(() => slipRecord.cleanup())
      schedule(() => slipRecord.cleanup(), DURATION.slow + DURATION.short)
    }

    schedule(() => {
      if (disposed || failDropped) return
      flightStarted = true

      animX = runAnim(
        slipXEl,
        [
          { transform: `translate3d(${startX}px, ${startY}px, 0)` },
          { transform: `translate3d(${targetX}px, ${startY}px, 0)` }
        ],
        {
          duration: DURATION.slow,
          easing: EASING.standard
        },
        'transform'
      )

      animYAscent = runAnim(
        slipYEl,
        [{ transform: 'translate3d(0, 0, 0)' }, { transform: `translate3d(0, ${apexDy}px, 0)` }],
        {
          duration: DURATION.fast,
          easing: EASING.decelerate
        },
        'transform'
      )

      animYDescent = runAnim(
        slipYEl,
        [
          { transform: `translate3d(0, ${apexDy}px, 0)` },
          { transform: `translate3d(0, ${dy}px, 0)` }
        ],
        {
          delay: DURATION.fast,
          duration: DURATION.panel,
          easing: EASING.standard
        },
        'transform'
      )

      animScale = runAnim(
        cardEl,
        [
          { transform: 'translate3d(0, -14px, 0) scale(1) rotate(0deg)' },
          { transform: 'translate3d(0, -14px, 0) scale(0.32) rotate(2.5deg)' }
        ],
        {
          duration: DURATION.slow,
          easing: EASING.standard
        }
      )

      animFade = runAnim(
        cardEl,
        [{ opacity: 1 }, { opacity: 0 }],
        {
          delay: DURATION.fast,
          duration: DURATION.panel,
          easing: EASING.decelerate
        },
        'opacity'
      )

      if (outcome === 'failed') {
        schedule(executeMidAirDrop, DURATION.short)
        return
      }

      // 飞抵右边缘中点：视觉就绪；成功仍等 saveResolved
      schedule(() => {
        if (disposed || outcome === 'failed' || failDropped) return
        visualReady = true
        reportSuccess()
      }, DURATION.medium)

      void animX.finished.finally(() => {
        if (!failDropped) slipRecord.cleanup()
      })
      schedule(() => {
        if (!failDropped) slipRecord.cleanup()
      }, DURATION.slow + DURATION.fast)
    }, DURATION.medium)

    const handle: HighlightSaveRitualPlayHandle = {
      succeed() {
        if (outcome !== 'pending') return
        saveResolved = true
        reportSuccess()
      },
      fail() {
        if (outcome === 'failed' || failDropped) return
        outcome = 'failed'
        if (flightStarted && !disposed) {
          executeMidAirDrop()
          return
        }
        if (!flightStarted && !disposed) {
          // 起飞前失败：起飞后半途坠落
          schedule(() => {
            if (failDropped) return
            if (!disposed) {
              executeMidAirDrop()
              return
            }
            flashRectsFailure()
            showPill(params.failMessage, 'danger')
          }, DURATION.medium + DURATION.short)
          return
        }
        // 纸条已卸（飞完后才失败）：撤回荧光 + 失败 pill
        flashRectsFailure()
        showPill(params.failMessage, 'danger')
      }
    }

    void params.savePromise.then(
      () => handle.succeed(),
      () => handle.fail()
    )

    return handle
  }

  return {
    play,
    showAssociation,
    showConfirm(message: string) {
      showPill(message, 'sage')
    },
    showFail(message: string) {
      showPill(message, 'danger')
    },
    setTheme(nextTheme: 'light' | 'dark') {
      theme = nextTheme === 'dark' ? 'dark' : 'light'
      if (host) host.setAttribute('data-theme', theme)
    },
    setInterfaceAnimationPreference(preference: InterfaceAnimationPreference) {
      interfaceAnimationPreference = parseInterfaceAnimationPreference(preference)
    },
    destroy() {
      activeSlips.forEach(s => s.cleanup())
      activeSlips.clear()
      if (echoHoldTimer) clearTimeout(echoHoldTimer)
      if (assocHoldTimer) clearTimeout(assocHoldTimer)
      if (burstResetTimer) clearTimeout(burstResetTimer)
      if (host) {
        closeContentPopoverHost(host)
        host.remove()
        host = null
      }
      shadow = null
      layer = null
      dockPulseEl = null
      echoPillEl = null
      echoTextEl = null
      assocEl = null
    },
    getActiveSlipCount() {
      return activeSlips.size
    }
  }
}
