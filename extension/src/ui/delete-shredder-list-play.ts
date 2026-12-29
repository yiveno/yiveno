/**
 * 金库列表删除 · 单行原地三步碎纸播放（切线 → 顶边铰链垂落 → 槽底堆积 → 收拢）。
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
  /** Promise 在该行三步+停留结束时 resolve（不含外层收拢） */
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

function buildFoldStrips(
  host: HTMLElement,
  spec: ListShredRowSpec,
  cardW: number,
  cardH: number,
  seed: number
): { strips: StripSpec[]; stripW: number; count: number } {
  const { count, stripW } = resolveStripLayout(cardW, 8)
  const printTemplate = document.createElement('div')
  printTemplate.className = 'dsr-fold-strip__print'
  printTemplate.style.width = `${cardW.toFixed(1)}px`
  printTemplate.style.height = `${cardH.toFixed(1)}px`
  // 真实标题/摘录按列对齐切片；禁止重复拼接模拟文本
  printTemplate.innerHTML = `
    <span class="dsr-fold-strip__rail"></span>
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

  const strips: StripSpec[] = []
  for (let i = 0; i < count; i++) {
    const el = document.createElement('div')
    el.className = spec.isBookmark ? 'dsr-fold-strip dsr-fold-strip--bookmark' : 'dsr-fold-strip'
    el.style.width = `${stripW.toFixed(2)}px`
    el.style.height = `${cardH.toFixed(1)}px`
    el.style.left = `${(i * stripW).toFixed(2)}px`
    el.style.opacity = String(STRIP_OPACITY_LOCKED)
    el.style.transform = 'perspective(380px) translate3d(0px, 0px, 0px) rotateX(0deg) scaleY(1)'

    const print = printTemplate.cloneNode(true) as HTMLDivElement
    print.style.left = `${(-i * stripW).toFixed(2)}px`
    const curl = document.createElement('span')
    curl.className = 'dsr-fold-strip__curl'
    el.append(print, curl)

    const tier = LIST_STRIP_TIER_ORDER[(i + seed * 3) % LIST_STRIP_TIER_ORDER.length]!
    const pileThicknessRatio = 0.17 + ((i * 11 + seed * 7) % 9) * 0.011
    const restTiltDeg = 54 + ((i * 7 + seed * 5) % 5) * 3
    const cosRest = Math.cos((restTiltDeg * Math.PI) / 180)
    const restScaleY = Number((pileThicknessRatio / cosRest).toFixed(3))
    const restTopY = Number((cardH * (1 - pileThicknessRatio)).toFixed(1))

    strips.push({ el, curl, tier, restTiltDeg, restScaleY, restTopY })
  }
  void host
  return { strips, stripW, count }
}

/**
 * API 成功后立刻量测并锁槽位高度、挂叠层；错峰 startDelay 只推迟开播，不推迟占位。
 * 三步演完后销毁叠层并 resolve；调用方再 removeLocally（槽位收拢 / 列表补位）。
 */
export function playListRowShred(input: {
  slotEl: HTMLElement
  cardEl: HTMLElement
  spec: ListShredRowSpec
  rowSeed: number
  startDelayMs?: number
  signal?: AbortSignal
}): ListShredRuntime {
  const timers: number[] = []
  const anims: Animation[] = []
  let settled = false
  let resolveDone: () => void = () => {}
  const done = new Promise<void>(resolve => {
    resolveDone = resolve
  })

  const cutlinesEl = document.createElement('div')
  cutlinesEl.className = 'dsr-row-cutlines'
  cutlinesEl.setAttribute('aria-hidden', 'true')
  const stripsEl = document.createElement('div')
  stripsEl.className = 'dsr-row-strips'
  stripsEl.setAttribute('aria-hidden', 'true')
  const floorEl = document.createElement('div')
  floorEl.className = 'dsr-row-pile-floor'
  floorEl.setAttribute('aria-hidden', 'true')

  // 同步占位：revision 重拉前先锁高度 + 挂可见叠层宿主，避免行被拆或 content-visibility 跳过绘制
  const slotRect = input.slotEl.getBoundingClientRect()
  const cardRect = input.cardEl.getBoundingClientRect()
  const slotH = Math.max(1, slotRect.height || cardRect.height)
  const cardW = Math.max(1, cardRect.width || slotRect.width)
  const cardH = Math.max(1, cardRect.height || slotH)
  input.slotEl.classList.add('dsr-vault-slot', 'dsr-vault-slot--shredding')
  input.slotEl.style.height = `${slotH.toFixed(1)}px`
  input.slotEl.style.minHeight = `${slotH.toFixed(1)}px`
  input.slotEl.style.overflow = 'hidden'
  input.slotEl.style.contentVisibility = 'visible'
  input.slotEl.append(cutlinesEl, stripsEl, floorEl)

  const { strips, stripW, count } = buildFoldStrips(
    input.slotEl,
    input.spec,
    cardW,
    cardH,
    input.rowSeed
  )
  cutlinesEl.innerHTML = buildCutlinesSvg(cardW, cardH, count, stripW)
  cutlinesEl.style.opacity = '1'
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
    timers.forEach(clearTimeout)
    anims.forEach(a => {
      try {
        a.cancel()
      } catch {
        // ignore
      }
    })
    // 销毁叠层；高度锁 / shredding 类保留到 removeLocally，避免收槽前列表先塌
    stripsEl.innerHTML = ''
    cutlinesEl.innerHTML = ''
    cutlinesEl.remove()
    stripsEl.remove()
    floorEl.remove()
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

/** 行是否与滚动根相交（屏外不演） */
export function isListRowInScrollView(rowEl: HTMLElement, scrollRoot: HTMLElement): boolean {
  const row = rowEl.getBoundingClientRect()
  const root = scrollRoot.getBoundingClientRect()
  return row.bottom > root.top + 1 && row.top < root.bottom - 1
}
