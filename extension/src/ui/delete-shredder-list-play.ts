/**
 * 金库列表删除 · 单行三步碎纸（切线 → 顶边铰链垂落 → 槽底堆积）。
 * 叠层挂 fixed portal（不挂虚拟行内），避免 overflow/content-visibility/Vue 补丁裁切或拆掉。
 * 仅 transform / opacity / clip-path；纸条 DOM 收拢后销毁。
 */

import {
  DELETE_SHREDDER_EASE_HINGE,
  DELETE_SHREDDER_EASE_STD,
  LIST_CUTLINES_MS,
  LIST_PILE_DWELL_MS,
  LIST_STRIP_DROOP_MS,
  LIST_STRIP_STAGGER_STEP_MS,
  LIST_STRIP_TIER_ORDER,
  resolveStripLayout,
  STRIP_OPACITY_LOCKED
} from '@/ui/delete-shredder-ritual-physics'

export type ListShredRowSpec = {
  title: string
  excerpt: string
  kindLabel: string
  domain: string
  savedAt: string
  isBookmark: boolean
}

export type ListShredRuntime = {
  cancel: () => void
  /** Promise 在该行三步+停留结束时 resolve（调用方再 removeLocally） */
  done: Promise<void>
}

function escapeHtml(str: string): string {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function buildCutlinesSvg(cardW: number, cardH: number, count: number, stripW: number): string {
  const lines: string[] = []
  for (let i = 1; i < count; i++) {
    const x = (i * stripW).toFixed(2)
    const gx = (i * stripW + 0.65).toFixed(2)
    lines.push(
      `<line x1="${x}" y1="1" x2="${x}" y2="${cardH - 1}" stroke="var(--dsr-cutline-ink)" stroke-width="0.75" />`
    )
    lines.push(
      `<line x1="${gx}" y1="1" x2="${gx}" y2="${cardH - 1}" stroke="var(--dsr-cutline-glint)" stroke-width="0.6" />`
    )
  }
  return `<svg viewBox="0 0 ${cardW.toFixed(1)} ${cardH.toFixed(1)}" preserveAspectRatio="none" aria-hidden="true">${lines.join('')}</svg>`
}

type StripSpec = {
  el: HTMLDivElement
  curl: HTMLSpanElement
  tier: number
  restTiltDeg: number
  restScaleY: number
  restTopY: number
}

type CardSurfaceSnapshot = {
  backgroundColor: string
  borderColor: string
  borderRadius: string
  color: string
  fontFamily: string
}

/** 克隆切片需同步的资产身份自定义属性（portal 挂 document.body 时仍保原卡色阶） */
const CARD_IDENTITY_CSS_VARS = [
  '--card-asset-color',
  '--card-asset-hover',
  '--card-asset-on',
  '--card-asset-selected-bg',
  '--card-asset-selected-border',
  '--card-asset-control-border',
  '--vault-hit-bg',
  '--vault-hit-fg',
  '--cloud-sync-muted',
  '--cloud-sync-unsynced'
] as const

function isVisibleCssColor(value: string | null | undefined): boolean {
  if (!value) return false
  const normalized = value.trim().toLowerCase()
  if (
    !normalized ||
    normalized === 'transparent' ||
    normalized === 'none' ||
    normalized === 'initial' ||
    normalized === 'inherit' ||
    normalized === 'unset'
  ) {
    return false
  }
  if (/^rgba?\(\s*0\s*[,\s]\s*0\s*[,\s]\s*0\s*(?:,|\/)\s*0(?:\.0+)?\s*\)$/.test(normalized)) {
    return false
  }
  return true
}

function readComputedStyleSafe(el: Element, pseudo?: string): CSSStyleDeclaration | null {
  try {
    return window.getComputedStyle(el, pseudo)
  } catch {
    return null
  }
}

function resolveCardSurfaceSnapshot(cardEl: HTMLElement): CardSurfaceSnapshot {
  const surfaceEl = cardEl.querySelector<HTMLElement>('.app-vault-item-card__body') ?? cardEl
  const surfaceCs = readComputedStyleSafe(surfaceEl)
  const cardCs = readComputedStyleSafe(cardEl)

  const pickColor = (primary: string | undefined, secondary: string | undefined): string => {
    if (isVisibleCssColor(primary)) return primary!.trim()
    if (isVisibleCssColor(secondary)) return secondary!.trim()
    return ''
  }

  const surfaceBorderWidth = surfaceCs ? Number.parseFloat(surfaceCs.borderTopWidth) : 0
  const cardBorderWidth = cardCs ? Number.parseFloat(cardCs.borderTopWidth) : 0
  const borderColor = pickColor(
    surfaceBorderWidth > 0 ? surfaceCs?.borderTopColor : undefined,
    cardBorderWidth > 0 ? cardCs?.borderTopColor : undefined
  )

  const borderRadius =
    surfaceCs?.borderRadius && surfaceCs.borderRadius !== '0px'
      ? surfaceCs.borderRadius
      : cardCs?.borderRadius && cardCs.borderRadius !== '0px'
        ? cardCs.borderRadius
        : ''

  return {
    backgroundColor: pickColor(surfaceCs?.backgroundColor, cardCs?.backgroundColor),
    borderColor,
    borderRadius,
    color: pickColor(surfaceCs?.color, cardCs?.color),
    fontFamily: surfaceCs?.fontFamily || cardCs?.fontFamily || ''
  }
}

/**
 * 克隆原卡片并固化当前计算样式（暖纸底 / 赭黄轨 / 青玉书签底 / 选中态 / 批注槽），
 * 确保切片挂进 body portal 后外观与碎前完全一致，绝不回退主题色。
 */
function buildClonedCardTemplate(cardEl: HTMLElement, cardW: number, cardH: number): HTMLElement {
  const clone = cardEl.cloneNode(true) as HTMLElement
  clone.classList.add('dsr-fold-strip__clone')
  clone.setAttribute('aria-hidden', 'true')

  const origRootCs = readComputedStyleSafe(cardEl)
  if (origRootCs) {
    for (const cssVar of CARD_IDENTITY_CSS_VARS) {
      const val = origRootCs.getPropertyValue(cssVar).trim()
      if (val) {
        clone.style.setProperty(cssVar, val)
      }
    }
  }

  const origNodes: Element[] = [cardEl, ...Array.from(cardEl.querySelectorAll('*'))]
  const cloneNodes: Element[] = [clone, ...Array.from(clone.querySelectorAll('*'))]
  const pairCount = Math.min(origNodes.length, cloneNodes.length)

  for (let idx = 0; idx < pairCount; idx++) {
    const src = origNodes[idx]!
    const dst = cloneNodes[idx]!
    dst.removeAttribute('id')
    dst.removeAttribute('name')
    dst.removeAttribute('for')
    dst.removeAttribute('autofocus')
    if (dst instanceof HTMLElement) {
      if (dst.hasAttribute('tabindex') || dst.tagName === 'BUTTON' || dst.tagName === 'A') {
        dst.tabIndex = -1
      }
    }

    const cs = readComputedStyleSafe(src)
    if (!cs) continue
    const dstStyle = (dst as HTMLElement | SVGElement).style
    if (!dstStyle) continue

    if (isVisibleCssColor(cs.color)) {
      dstStyle.color = cs.color
    }
    if (isVisibleCssColor(cs.backgroundColor)) {
      dstStyle.backgroundColor = cs.backgroundColor
    }
    if (cs.backgroundImage && cs.backgroundImage !== 'none') {
      dstStyle.backgroundImage = cs.backgroundImage
    }
    if (Number.parseFloat(cs.borderTopWidth) > 0 && isVisibleCssColor(cs.borderTopColor)) {
      dstStyle.borderTopColor = cs.borderTopColor
    }
    if (Number.parseFloat(cs.borderRightWidth) > 0 && isVisibleCssColor(cs.borderRightColor)) {
      dstStyle.borderRightColor = cs.borderRightColor
    }
    if (Number.parseFloat(cs.borderBottomWidth) > 0 && isVisibleCssColor(cs.borderBottomColor)) {
      dstStyle.borderBottomColor = cs.borderBottomColor
    }
    if (Number.parseFloat(cs.borderLeftWidth) > 0 && isVisibleCssColor(cs.borderLeftColor)) {
      dstStyle.borderLeftColor = cs.borderLeftColor
    }
    if (cs.boxShadow && cs.boxShadow !== 'none') {
      dstStyle.boxShadow = cs.boxShadow
    }
    if (cs.opacity && cs.opacity !== '1') {
      dstStyle.opacity = cs.opacity
    }

    // 固化划重点引文左轨 ::before 计算色（常规赭黄轨 / 选中态深赭轨）
    if (src.classList.contains('type-card-highlight-quote__quote')) {
      const beforeCs = readComputedStyleSafe(src, '::before')
      if (beforeCs && isVisibleCssColor(beforeCs.backgroundColor)) {
        dstStyle.setProperty('--dsr-cloned-rail-bg', beforeCs.backgroundColor)
      }
    }
  }

  clone.style.position = 'absolute'
  clone.style.top = '0'
  clone.style.left = '0'
  clone.style.width = `${cardW.toFixed(1)}px`
  clone.style.height = `${cardH.toFixed(1)}px`
  clone.style.margin = '0'
  clone.style.visibility = 'visible'
  clone.style.pointerEvents = 'none'
  return clone
}

function buildFallbackPrintTemplate(
  spec: ListShredRowSpec,
  surface: CardSurfaceSnapshot,
  cardW: number,
  cardH: number
): HTMLDivElement {
  const printTemplate = document.createElement('div')
  printTemplate.className = 'dsr-fold-strip__print'
  printTemplate.style.width = `${cardW.toFixed(1)}px`
  printTemplate.style.height = `${cardH.toFixed(1)}px`
  if (surface.color) {
    printTemplate.style.color = surface.color
  }
  if (surface.fontFamily) {
    printTemplate.style.fontFamily = surface.fontFamily
  }
  // 真实标题/摘录按列对齐切片；禁止重复拼接模拟文本
  printTemplate.innerHTML = `
    ${spec.isBookmark ? '' : '<span class="dsr-fold-strip__rail"></span>'}
    <div class="dsr-fold-strip__top">
      <span class="dsr-fold-strip__pill">${escapeHtml(spec.kindLabel)}</span>
      <p class="dsr-fold-strip__title">${escapeHtml(spec.title)}</p>
    </div>
    <p class="dsr-fold-strip__excerpt">${escapeHtml(spec.excerpt)}</p>
    <div class="dsr-fold-strip__footer">
      <span>${escapeHtml(spec.domain)}</span>
      <span>${escapeHtml(spec.savedAt)}</span>
    </div>
  `
  return printTemplate
}

function buildFoldStrips(
  cardEl: HTMLElement,
  spec: ListShredRowSpec,
  surface: CardSurfaceSnapshot,
  cardW: number,
  cardH: number,
  seed: number
): { strips: StripSpec[]; stripW: number; count: number } {
  const { count, stripW } = resolveStripLayout(cardW, 8)
  const sliceTemplate =
    cardEl.childElementCount > 0
      ? buildClonedCardTemplate(cardEl, cardW, cardH)
      : buildFallbackPrintTemplate(spec, surface, cardW, cardH)

  const strips: StripSpec[] = []
  for (let i = 0; i < count; i++) {
    const el = document.createElement('div')
    el.className = spec.isBookmark
      ? 'dsr-fold-strip dsr-fold-strip--bookmark'
      : 'dsr-fold-strip dsr-fold-strip--highlight'
    el.style.width = `${stripW.toFixed(2)}px`
    el.style.height = `${cardH.toFixed(1)}px`
    el.style.left = `${(i * stripW).toFixed(2)}px`
    el.style.opacity = String(STRIP_OPACITY_LOCKED)
    el.style.transform = 'perspective(380px) translate3d(0px, 0px, 0px) rotateX(0deg) scaleY(1)'
    el.style.transformOrigin = 'center top'
    // 继承卡片当前计算底色与边色，保证常规/选中/深浅色均直接碎，不闪切色板
    if (surface.backgroundColor) {
      el.style.backgroundColor = surface.backgroundColor
    }
    if (surface.borderColor) {
      el.style.borderRightColor = surface.borderColor
      el.style.borderBottomColor = surface.borderColor
    }

    const slice = sliceTemplate.cloneNode(true) as HTMLElement
    slice.style.left = `${(-i * stripW).toFixed(2)}px`
    const curl = document.createElement('span')
    curl.className = 'dsr-fold-strip__curl'
    el.append(slice, curl)

    const tier = LIST_STRIP_TIER_ORDER[(i + seed * 3) % LIST_STRIP_TIER_ORDER.length]!
    const pileThicknessRatio = 0.17 + ((i * 11 + seed * 7) % 9) * 0.011
    const restTiltDeg = 54 + ((i * 7 + seed * 5) % 5) * 3
    const cosRest = Math.cos((restTiltDeg * Math.PI) / 180)
    const restScaleY = Number((pileThicknessRatio / cosRest).toFixed(3))
    const restTopY = Number((cardH * (1 - pileThicknessRatio)).toFixed(1))

    strips.push({ el, curl, tier, restTiltDeg, restScaleY, restTopY })
  }
  return { strips, stripW, count }
}

/**
 * 叠层挂 document.body：fixed 相对视口，不被页面 shell transform / 列表 overflow 改基准或裁切。
 * （勿挂 .vault-shred-chrome：其祖先若有 transform，fixed 会变成相对该祖先。）
 */
function resolvePortalParent(): HTMLElement {
  return document.body
}

/**
 * API 成功后立刻：锁槽高度 + fixed portal 挂切线/纸条；startDelay 只推迟开播。
 * 三步演完销毁 portal 后 resolve；调用方再 removeLocally。
 */
export function playListRowShred(input: {
  slotEl: HTMLElement
  cardEl: HTMLElement
  spec: ListShredRowSpec
  rowSeed: number
  startDelayMs?: number
  scrollRoot?: HTMLElement | null
  signal?: AbortSignal
}): ListShredRuntime {
  const timers: number[] = []
  const anims: Animation[] = []
  let settled = false
  let scrollRaf = 0
  let resolveDone: () => void = () => {}
  const done = new Promise<void>(resolve => {
    resolveDone = resolve
  })

  // 先解除虚拟行 content-visibility: auto 跳过绘制，再量槽位与卡片真实几何，防测出 0 高
  input.slotEl.style.contentVisibility = 'visible'
  const slotRect = input.slotEl.getBoundingClientRect()
  const cardRect = input.cardEl.getBoundingClientRect()
  const slotH = Math.max(1, slotRect.height || cardRect.height)
  const portalTop = cardRect.height > 0 ? cardRect.top : slotRect.top
  const portalLeft = cardRect.width > 0 ? cardRect.left : slotRect.left
  const cardW = Math.max(1, cardRect.width || slotRect.width)
  const cardH = Math.max(1, cardRect.height || slotH)

  // 槽位占位：仪式中保留高度，列表不先塌；切线阶段仍露原卡，垂落时再藏
  input.slotEl.classList.add('dsr-vault-slot', 'dsr-vault-slot--shredding')
  input.slotEl.style.height = `${slotH.toFixed(1)}px`
  input.slotEl.style.minHeight = `${slotH.toFixed(1)}px`
  input.slotEl.style.overflow = 'hidden'

  const surface = resolveCardSurfaceSnapshot(input.cardEl)
  const portal = document.createElement('div')
  portal.className = 'dsr-vault-portal'
  portal.setAttribute('aria-hidden', 'true')
  portal.setAttribute('data-dsr-portal', '1')
  // 内联关键定位：即使结构 CSS chunk 未挂也能看见
  portal.style.position = 'fixed'
  portal.style.top = `${portalTop.toFixed(1)}px`
  portal.style.left = `${portalLeft.toFixed(1)}px`
  portal.style.width = `${cardW.toFixed(1)}px`
  portal.style.height = `${cardH.toFixed(1)}px`
  // 内联须为数字；类名 .dsr-vault-portal 另用 token 叠层
  portal.style.zIndex = '100'
  portal.style.pointerEvents = 'none'
  portal.style.overflow = 'hidden'
  portal.style.borderRadius = surface.borderRadius || 'var(--radius-lg, 12px)'
  portal.style.background = 'transparent'
  portal.style.boxSizing = 'border-box'

  const syncPortalRect = () => {
    scrollRaf = 0
    if (settled) return
    const nextCard = input.cardEl.getBoundingClientRect()
    const nextSlot = input.slotEl.getBoundingClientRect()
    const top = nextCard.height > 0 ? nextCard.top : nextSlot.top
    const left = nextCard.width > 0 ? nextCard.left : nextSlot.left
    portal.style.top = `${top.toFixed(1)}px`
    portal.style.left = `${left.toFixed(1)}px`
  }

  const onScroll = () => {
    if (settled || scrollRaf) return
    scrollRaf = window.requestAnimationFrame(syncPortalRect)
  }

  const scrollTarget: EventTarget = input.scrollRoot ?? window
  scrollTarget.addEventListener('scroll', onScroll, { passive: true })

  const cutlinesEl = document.createElement('div')
  cutlinesEl.className = 'dsr-row-cutlines'
  cutlinesEl.setAttribute('aria-hidden', 'true')
  cutlinesEl.style.position = 'absolute'
  cutlinesEl.style.inset = '0'
  cutlinesEl.style.zIndex = '2'
  cutlinesEl.style.pointerEvents = 'none'
  cutlinesEl.style.opacity = '1'

  const stripsEl = document.createElement('div')
  stripsEl.className = 'dsr-row-strips'
  stripsEl.setAttribute('aria-hidden', 'true')
  stripsEl.style.position = 'absolute'
  stripsEl.style.inset = '0'
  stripsEl.style.zIndex = '3'
  stripsEl.style.pointerEvents = 'none'
  stripsEl.style.overflow = 'hidden'
  if (surface.borderRadius) {
    stripsEl.style.borderRadius = surface.borderRadius
  }

  const floorEl = document.createElement('div')
  floorEl.className = 'dsr-row-pile-floor'
  floorEl.setAttribute('aria-hidden', 'true')
  floorEl.style.position = 'absolute'
  floorEl.style.left = '0'
  floorEl.style.right = '0'
  floorEl.style.bottom = '0'
  floorEl.style.height = 'var(--space-dsr-pile-h, 10px)'
  floorEl.style.zIndex = '4'
  floorEl.style.pointerEvents = 'none'
  floorEl.style.opacity = '0'

  portal.append(cutlinesEl, stripsEl, floorEl)
  resolvePortalParent().appendChild(portal)

  const { strips, stripW, count } = buildFoldStrips(
    input.cardEl,
    input.spec,
    surface,
    cardW,
    cardH,
    input.rowSeed
  )
  cutlinesEl.innerHTML = buildCutlinesSvg(cardW, cardH, count, stripW)
  cutlinesEl.style.clipPath = 'inset(0px 100% 0px 0px)'

  const schedule = (fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms)
    timers.push(id)
    return id
  }

  const anim = (el: Element, keyframes: Keyframe[], opts: KeyframeAnimationOptions) => {
    const inst = el.animate(keyframes, { fill: 'forwards', ...opts })
    anims.push(inst)
    return inst
  }

  const finish = () => {
    if (settled) return
    settled = true
    scrollTarget.removeEventListener('scroll', onScroll)
    if (scrollRaf) {
      window.cancelAnimationFrame(scrollRaf)
      scrollRaf = 0
    }
    timers.forEach(clearTimeout)
    anims.forEach(a => {
      try {
        a.cancel()
      } catch {
        // ignore
      }
    })
    stripsEl.innerHTML = ''
    cutlinesEl.innerHTML = ''
    portal.remove()
    input.slotEl.classList.remove('dsr-vault-slot--dropping')
    resolveDone()
  }

  const cancel = () => {
    finish()
  }

  input.signal?.addEventListener('abort', cancel, { once: true })

  if (input.signal?.aborted) {
    cancel()
    return { cancel, done }
  }

  const startDelay = Math.max(0, input.startDelayMs ?? 0)

  schedule(() => {
    if (settled || input.signal?.aborted) {
      cancel()
      return
    }

    anim(
      cutlinesEl,
      [
        { clipPath: 'inset(0px 100% 0px 0px)', opacity: 1 },
        { clipPath: 'inset(0px 0% 0px 0px)', opacity: 1 }
      ],
      { duration: LIST_CUTLINES_MS, easing: 'linear' }
    )

    schedule(() => {
      if (settled || input.signal?.aborted) {
        cancel()
        return
      }
      input.slotEl.classList.add('dsr-vault-slot--dropping')
      input.cardEl.style.visibility = 'hidden'
      // 垂落阶段露出偏暗凹槽底（非纸面同色白底），让 7–9px 竖纸条弯折垂落清晰可见
      portal.classList.add('dsr-vault-portal--dropping')
      portal.style.background = 'var(--dsr-slot-well-bg, var(--surface-2, #e8ece5))'
      portal.style.border = '1px dashed var(--border, #ced8cb)'
      cutlinesEl.style.opacity = '0'

      stripsEl.innerHTML = ''
      const frag = document.createDocumentFragment()
      for (const s of strips) {
        frag.appendChild(s.el)
        const stripDelay = s.tier * LIST_STRIP_STAGGER_STEP_MS
        const mid1Y = (s.restTopY * 0.16).toFixed(1)
        const mid2Y = (s.restTopY * 0.62).toFixed(1)
        anim(
          s.el,
          [
            {
              opacity: STRIP_OPACITY_LOCKED,
              transform: 'perspective(380px) translate3d(0px, 0px, 0px) rotateX(0deg) scaleY(1)',
              easing: DELETE_SHREDDER_EASE_HINGE
            },
            {
              opacity: STRIP_OPACITY_LOCKED,
              transform: `perspective(380px) translate3d(0px, ${mid1Y}px, 0px) rotateX(28deg) scaleY(0.92)`,
              offset: 0.3,
              easing: 'linear'
            },
            {
              opacity: STRIP_OPACITY_LOCKED,
              transform: `perspective(380px) translate3d(0px, ${mid2Y}px, 0px) rotateX(48deg) scaleY(0.64)`,
              offset: 0.68,
              easing: DELETE_SHREDDER_EASE_STD
            },
            {
              opacity: STRIP_OPACITY_LOCKED,
              transform: `perspective(380px) translate3d(0px, ${s.restTopY}px, 0px) rotateX(${s.restTiltDeg}deg) scaleY(${s.restScaleY})`
            }
          ],
          { delay: stripDelay, duration: LIST_STRIP_DROOP_MS }
        )
        anim(s.curl, [{ opacity: 0 }, { opacity: 0.52, offset: 0.45 }, { opacity: 0.72 }], {
          delay: stripDelay,
          duration: LIST_STRIP_DROOP_MS,
          easing: DELETE_SHREDDER_EASE_STD
        })
      }
      stripsEl.appendChild(frag)

      anim(floorEl, [{ opacity: 0 }, { opacity: 1 }], {
        delay: Math.round(LIST_STRIP_DROOP_MS * 0.65),
        duration: 180,
        easing: DELETE_SHREDDER_EASE_STD
      })

      const allLandedAt =
        (LIST_STRIP_TIER_ORDER.length - 1) * LIST_STRIP_STAGGER_STEP_MS + LIST_STRIP_DROOP_MS
      schedule(() => {
        finish()
      }, allLandedAt + LIST_PILE_DWELL_MS)
    }, LIST_CUTLINES_MS)
  }, startDelay)

  return { cancel, done }
}
