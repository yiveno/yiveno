/**
 * 细滚动条显形绑定（扩展 / 官网共用）· 显隐状态机单源。
 *
 * 单调流转：scrolling → dwelling → fading → idle
 * - 淡出中：忽略邻近；新 scroll 可回到 scrolling（持续显形，非「亮一下再隐」）
 * - 邻近区：仅 idle → scrolling 唤醒；dwelling/fading 不重复加类
 * - 淡出：宿主 CSS 变量分步降透明（webkit 伪元素 transition 不可靠）
 * - scroll：rAF 合并；passive；有 scrollend 时停滚后再开停留；无则 rAF 后 dwell 兜底
 * - pointermove：rAF 合批；同帧查找缓存，避免每事件同步回流
 */

/** 细档显形 class（与 scrollbar.css 一致） */
export const SCROLLING_SCROLLBAR_CLASS = 'is-scrolling' as const

/** 淡出中 class：禁用 hover 可抓跳变；配合分步色 */
export const SCROLLING_SCROLLBAR_FADING_CLASS = 'is-scrollbar-fading' as const

/** 停滚 / 离邻近后保持显形（单源；扩展/官网同值） */
export const SCROLLING_SCROLLBAR_HIDE_MS = 2200

/** 淡出时长；reduced-motion 时跳过分步、直切静止（仍保留停留） */
export const SCROLLING_SCROLLBAR_FADE_MS = 700

/** 淡出分步数（加密保证连续无台阶感；步进改 --yiveno-scrollbar-thumb-bg） */
export const SCROLLING_SCROLLBAR_FADE_STEPS = 16

/** 滚动容器右缘找回带 */
export const SCROLLING_SCROLLBAR_PROXIMITY_PX = 24

/** 宿主上驱动拇指色的变量（伪元素读此变量） */
export const SCROLLING_SCROLLBAR_THUMB_BG_VAR = '--yiveno-scrollbar-thumb-bg' as const

type ScrollbarPhase = 'idle' | 'scrolling' | 'dwelling' | 'fading'

const phaseByEl = new WeakMap<Element, ScrollbarPhase>()
const dwellTimers = new WeakMap<Element, ReturnType<typeof setTimeout>>()
const fadeTimers = new WeakMap<Element, ReturnType<typeof setTimeout>>()

function getPhase(el: Element): ScrollbarPhase {
  return phaseByEl.get(el) ?? 'idle'
}

function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}

/** 宿主是否支持 scrollend（Chrome 114+；无则 scroll rAF 后直接开停留）。 */
export function supportsScrollEndEvent(
  globalObj: Pick<typeof globalThis, 'window'> | typeof globalThis = globalThis
): boolean {
  const win = 'window' in globalObj ? globalObj.window : undefined
  if (!win || typeof win !== 'object') {
    return false
  }
  return 'onscrollend' in win
}

function clearDwellTimer(el: Element): void {
  const prev = dwellTimers.get(el)
  if (prev !== undefined) {
    clearTimeout(prev)
    dwellTimers.delete(el)
  }
}

function clearFadeTimer(el: Element): void {
  const prev = fadeTimers.get(el)
  if (prev !== undefined) {
    clearTimeout(prev)
    fadeTimers.delete(el)
  }
}

function clearAllTimers(el: Element): void {
  clearDwellTimer(el)
  clearFadeTimer(el)
}

function setThumbBg(el: Element, value: string | null): void {
  if (!(el instanceof HTMLElement)) {
    return
  }
  if (value === null) {
    el.style.removeProperty(SCROLLING_SCROLLBAR_THUMB_BG_VAR)
  } else {
    el.style.setProperty(SCROLLING_SCROLLBAR_THUMB_BG_VAR, value)
  }
}

function enterIdle(el: Element): void {
  clearAllTimers(el)
  phaseByEl.set(el, 'idle')
  el.classList.remove(SCROLLING_SCROLLBAR_CLASS, SCROLLING_SCROLLBAR_FADING_CLASS)
  setThumbBg(el, null)
}

/**
 * 进入 / 保持滚动显形。可自 fading 打断（用户又滚）→ 持续显形，非闪一下。
 */
function enterScrolling(el: Element): void {
  clearAllTimers(el)
  phaseByEl.set(el, 'scrolling')
  el.classList.add(SCROLLING_SCROLLBAR_CLASS)
  el.classList.remove(SCROLLING_SCROLLBAR_FADING_CLASS)
  setThumbBg(el, 'var(--scrollbar-thumb-scroll)')
}

/**
 * 停留计时结束后进入淡出；held（邻近/拖拽）时不进入。
 */
function scheduleDwell(el: Element, held: ReadonlySet<Element>): void {
  if (held.has(el)) {
    clearDwellTimer(el)
    return
  }
  const phase = getPhase(el)
  if (phase === 'fading' || phase === 'idle') {
    return
  }
  clearDwellTimer(el)
  phaseByEl.set(el, 'dwelling')
  dwellTimers.set(
    el,
    setTimeout(() => {
      dwellTimers.delete(el)
      if (held.has(el)) {
        phaseByEl.set(el, 'scrolling')
        return
      }
      enterFading(el, held)
    }, SCROLLING_SCROLLBAR_HIDE_MS)
  )
}

/**
 * 淡出：分步降低 color-mix 比例；完成后 idle。
 * reduced-motion：保留停留已发生，此处直切 idle。
 */
function enterFading(el: Element, held: ReadonlySet<Element>): void {
  if (held.has(el)) {
    phaseByEl.set(el, 'scrolling')
    return
  }
  if (getPhase(el) === 'idle') {
    return
  }
  clearAllTimers(el)
  phaseByEl.set(el, 'fading')
  el.classList.add(SCROLLING_SCROLLBAR_CLASS, SCROLLING_SCROLLBAR_FADING_CLASS)

  if (prefersReducedMotion()) {
    enterIdle(el)
    return
  }

  const steps = SCROLLING_SCROLLBAR_FADE_STEPS
  const stepMs = Math.max(1, Math.round(SCROLLING_SCROLLBAR_FADE_MS / steps))
  let step = 0

  const tick = (): void => {
    if (getPhase(el) !== 'fading' || held.has(el)) {
      fadeTimers.delete(el)
      return
    }
    step += 1
    const remain = Math.max(0, 1 - step / steps)
    const pct = Math.round(38 * remain)
    setThumbBg(el, `color-mix(in srgb, var(--border) ${pct}%, transparent)`)
    if (step >= steps) {
      fadeTimers.delete(el)
      enterIdle(el)
      return
    }
    fadeTimers.set(el, setTimeout(tick, stepMs))
  }

  setThumbBg(el, 'var(--scrollbar-thumb-scroll)')
  fadeTimers.set(el, setTimeout(tick, stepMs))
}

function isExempt(el: Element): boolean {
  return Boolean(el.closest('.yiveno-scrollbar-exempt'))
}

/**
 * scroll 事件 target：元素滚动 → Element；视口滚动 → Document（须落到 scrollingElement）。
 */
export function resolveScrollTarget(target: EventTarget | null): Element | null {
  if (target instanceof Element) {
    return isExempt(target) ? null : target
  }
  const isDocumentNode =
    (typeof Document !== 'undefined' && target instanceof Document) ||
    (typeof Node !== 'undefined' &&
      target instanceof Node &&
      target.nodeType === Node.DOCUMENT_NODE)
  if (!isDocumentNode || !(target instanceof Node)) {
    return null
  }
  const doc = target as Document
  const scrolling = doc.scrollingElement ?? doc.documentElement
  if (scrolling instanceof Element && !isExempt(scrolling)) {
    return scrolling
  }
  return null
}

function isVerticallyScrollable(el: Element): boolean {
  if (!(el instanceof HTMLElement)) {
    return false
  }
  if (isExempt(el)) {
    return false
  }
  const style = getComputedStyle(el)
  const overflowY = style.overflowY
  if (overflowY !== 'auto' && overflowY !== 'scroll' && overflowY !== 'overlay') {
    return false
  }
  return el.scrollHeight > el.clientHeight + 1
}

export function isScrollbarProximity(
  el: Element,
  clientX: number,
  clientY: number,
  proximityPx: number = SCROLLING_SCROLLBAR_PROXIMITY_PX
): boolean {
  const rect = el.getBoundingClientRect()
  if (clientY < rect.top || clientY > rect.bottom) {
    return false
  }
  const bandLeft = rect.right - proximityPx
  return clientX >= bandLeft && clientX <= rect.right
}

export function findProximityScrollContainer(
  clientX: number,
  clientY: number,
  proximityPx: number = SCROLLING_SCROLLBAR_PROXIMITY_PX
): Element | null {
  if (typeof document === 'undefined') {
    return null
  }
  let current: Element | null = document.elementFromPoint(clientX, clientY)
  while (current) {
    if (
      isVerticallyScrollable(current) &&
      isScrollbarProximity(current, clientX, clientY, proximityPx)
    ) {
      return current
    }
    current = current.parentElement
  }
  const scrolling = document.scrollingElement
  if (
    scrolling instanceof Element &&
    isVerticallyScrollable(scrolling) &&
    isScrollbarProximity(scrolling, clientX, clientY, proximityPx)
  ) {
    return scrolling
  }
  return null
}

/** 测试用：读当前相位 */
export function getScrollbarPhaseForTest(el: Element): ScrollbarPhase {
  return getPhase(el)
}

/**
 * 在 root 上捕获 scroll + 指针邻近找回；返回卸载函数。
 */
export function bindScrollingScrollbarIndicator(root: ParentNode = document): () => void {
  const held = new Set<Element>()
  let proximityEl: Element | null = null
  let draggingEl: Element | null = null
  const pendingScrollTargets = new Set<Element>()
  let scrollRaf = 0
  const useScrollEnd = supportsScrollEndEvent()
  const scrollListenerOpts: AddEventListenerOptions = { capture: true, passive: true }

  const syncHeld = (): void => {
    held.clear()
    if (proximityEl) {
      held.add(proximityEl)
    }
    if (draggingEl) {
      held.add(draggingEl)
    }
  }

  const flushScrollBatch = (): void => {
    scrollRaf = 0
    const batch = [...pendingScrollTargets]
    pendingScrollTargets.clear()
    for (const target of batch) {
      // 惯性续滚 / 新滚：进入 scrolling（可打断 fading）
      enterScrolling(target)
      // 无 scrollend：在合并后的帧开停留；有则等 scrollend
      if (!useScrollEnd) {
        scheduleDwell(target, held)
      }
    }
  }

  const onScroll = (event: Event): void => {
    const target = resolveScrollTarget(event.target)
    if (!target) {
      return
    }
    pendingScrollTargets.add(target)
    if (scrollRaf !== 0) {
      return
    }
    scrollRaf = requestAnimationFrame(flushScrollBatch)
  }

  const onScrollEnd = (event: Event): void => {
    const target = resolveScrollTarget(event.target)
    if (!target) {
      return
    }
    // 停滚：确保显形后开停留计时
    if (getPhase(target) === 'idle' || getPhase(target) === 'fading') {
      enterScrolling(target)
    }
    scheduleDwell(target, held)
  }

  /**
   * 指针邻近查找：move 经 rAF 合批；同坐标缓存供 down 复用。
   * 保证单帧多次 move/down 至多一次 findProximityScrollContainer（布局读）。
   */
  let pendingPointer: { x: number; y: number } | null = null
  let pointerRaf = 0
  let cachedLookupX = Number.NaN
  let cachedLookupY = Number.NaN
  let cachedLookupEl: Element | null = null
  let lookupCacheValid = false

  const lookupProximityCached = (clientX: number, clientY: number): Element | null => {
    if (lookupCacheValid && cachedLookupX === clientX && cachedLookupY === clientY) {
      return cachedLookupEl
    }
    cachedLookupEl = findProximityScrollContainer(clientX, clientY)
    cachedLookupX = clientX
    cachedLookupY = clientY
    lookupCacheValid = true
    return cachedLookupEl
  }

  const invalidatePointerLookupCache = (): void => {
    lookupCacheValid = false
  }

  const applyProximityFromPoint = (clientX: number, clientY: number): void => {
    const raw = lookupProximityCached(clientX, clientY)
    // 淡出中忽略邻近（不得 held 卡住淡出，也不得重新加亮）
    const next = raw && getPhase(raw) !== 'fading' ? raw : null
    if (next === proximityEl) {
      return
    }
    const prev = proximityEl
    proximityEl = next
    syncHeld()

    if (next) {
      // 邻近只在静止态唤醒；停留期仅清计时保持显形，不重复加类
      if (getPhase(next) === 'idle') {
        enterScrolling(next)
      } else if (getPhase(next) === 'dwelling') {
        clearDwellTimer(next)
        phaseByEl.set(next, 'scrolling')
      } else if (getPhase(next) === 'scrolling') {
        clearDwellTimer(next)
      }
    }

    if (prev && prev !== next && prev !== draggingEl) {
      const prevPhase = getPhase(prev)
      if (prevPhase === 'fading' || prevPhase === 'idle') {
        return
      }
      scheduleDwell(prev, held)
    }
  }

  const flushPointerBatch = (): void => {
    pointerRaf = 0
    if (!pendingPointer) {
      return
    }
    const { x, y } = pendingPointer
    pendingPointer = null
    // 新帧开始：旧缓存作废，本帧合批只查一次
    invalidatePointerLookupCache()
    applyProximityFromPoint(x, y)
  }

  const onPointerMove = (event: PointerEvent): void => {
    pendingPointer = { x: event.clientX, y: event.clientY }
    if (pointerRaf !== 0) {
      return
    }
    pointerRaf = requestAnimationFrame(flushPointerBatch)
  }

  const onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0) {
      return
    }
    // 按下须同步响应：先落地未刷的 move（同坐标复用缓存），再处理 down
    if (pointerRaf !== 0) {
      cancelAnimationFrame(pointerRaf)
      pointerRaf = 0
      if (pendingPointer) {
        const { x, y } = pendingPointer
        pendingPointer = null
        invalidatePointerLookupCache()
        applyProximityFromPoint(x, y)
      }
    }
    const near = lookupProximityCached(event.clientX, event.clientY)
    if (!near) {
      return
    }
    const phase = getPhase(near)
    // 淡出中不因按下闪亮；静止可唤醒；已显形则保持
    if (phase === 'fading') {
      return
    }
    draggingEl = near
    proximityEl = near
    syncHeld()
    if (phase === 'idle') {
      enterScrolling(near)
    } else {
      clearDwellTimer(near)
      phaseByEl.set(near, 'scrolling')
    }
  }

  const endDrag = (): void => {
    if (!draggingEl) {
      return
    }
    const was = draggingEl
    draggingEl = null
    syncHeld()
    if (proximityEl !== was && getPhase(was) !== 'fading' && getPhase(was) !== 'idle') {
      scheduleDwell(was, held)
    }
  }

  root.addEventListener('scroll', onScroll, scrollListenerOpts)
  if (useScrollEnd) {
    root.addEventListener('scrollend', onScrollEnd, scrollListenerOpts)
  }
  root.addEventListener('pointermove', onPointerMove as EventListener, {
    capture: true,
    passive: true
  })
  root.addEventListener('pointerdown', onPointerDown as EventListener, true)
  root.addEventListener('pointerup', endDrag, true)
  root.addEventListener('pointercancel', endDrag, true)

  return () => {
    if (scrollRaf !== 0) {
      cancelAnimationFrame(scrollRaf)
      scrollRaf = 0
    }
    if (pointerRaf !== 0) {
      cancelAnimationFrame(pointerRaf)
      pointerRaf = 0
    }
    pendingScrollTargets.clear()
    pendingPointer = null
    root.removeEventListener('scroll', onScroll, scrollListenerOpts)
    if (useScrollEnd) {
      root.removeEventListener('scrollend', onScrollEnd, scrollListenerOpts)
    }
    root.removeEventListener('pointermove', onPointerMove as EventListener, true)
    root.removeEventListener('pointerdown', onPointerDown as EventListener, true)
    root.removeEventListener('pointerup', endDrag, true)
    root.removeEventListener('pointercancel', endDrag, true)
    for (const el of held) {
      enterIdle(el)
    }
    held.clear()
    proximityEl = null
    draggingEl = null
  }
}
