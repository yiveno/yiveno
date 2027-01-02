/**
 * 导入拆箱上架舞台：书架格位构建、飞片节点、WAAPI 编排（仅 transform/opacity）。
 */
import {
  IMPORT_UNBOX_CUBBIES,
  IMPORT_UNBOX_CUBBY_H,
  IMPORT_UNBOX_CUBBY_W,
  IMPORT_UNBOX_FAIL_LANDINGS,
  IMPORT_UNBOX_FLAP_MATRICES,
  type ImportUnboxSampling
} from '@/ui/import-unbox-ritual-meta'

const SVG_NS = 'http://www.w3.org/2000/svg'
const EASE_STD = 'cubic-bezier(0.2, 0, 0, 1)'
const EASE_EMP = 'cubic-bezier(0.16, 1, 0.3, 1)'

export type ImportUnboxRitualVisualState =
  'idle' | 'importing' | 'animating' | 'settled' | 'undoing' | 'undone'

/** 撤销倒放总时长：≤ 上架 totalMs，且封顶 2000ms */
export function resolveImportUnboxUndoTotalMs(sampling: ImportUnboxSampling): number {
  return Math.min(sampling.totalMs, 2000)
}

function elSvg(tag: string, attrs: Record<string, string | number> = {}): SVGElement {
  const node = document.createElementNS(SVG_NS, tag)
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v))
  }
  return node
}

export function buildImportUnboxBookshelfCubbies(cubbiesLayer: SVGGElement): void {
  cubbiesLayer.replaceChildren()
  for (const cubby of IMPORT_UNBOX_CUBBIES) {
    const g = elSvg('g', { 'data-cubby': cubby.index })
    g.appendChild(
      elSvg('rect', {
        x: cubby.x,
        y: cubby.y,
        width: IMPORT_UNBOX_CUBBY_W,
        height: IMPORT_UNBOX_CUBBY_H,
        rx: 2,
        fill: 'var(--epr-cubby-bg)'
      })
    )
    g.appendChild(
      elSvg('rect', {
        x: cubby.x,
        y: cubby.y,
        width: IMPORT_UNBOX_CUBBY_W,
        height: 4,
        rx: 1,
        fill: 'var(--epr-cubby-shade)',
        opacity: 0.75
      })
    )

    const cardSpecs = [
      {
        tier: 1,
        dx: 3,
        dy: 9,
        w: 7.5,
        h: 28,
        rot: 0,
        fill: 'var(--epr-slip-bg)',
        railOpacity: 0.92
      },
      {
        tier: 2,
        dx: 11.5,
        dy: 6,
        w: 8,
        h: 31,
        rot: -2,
        fill: 'var(--epr-slip-bg-back)',
        railOpacity: 0.72
      },
      {
        tier: 3,
        dx: 20.5,
        dy: 10,
        w: 7.5,
        h: 27,
        rot: 3.5,
        fill: 'var(--epr-slip-bg)',
        railOpacity: 0.92
      }
    ] as const

    for (const card of cardSpecs) {
      const slotWrap = elSvg('g', {
        transform: `translate(${cubby.x + card.dx}, ${cubby.y + card.dy}) rotate(${card.rot}, ${card.w / 2}, ${card.h})`
      })
      const cg = elSvg('g', {
        class: 'iur-anim iur-shelved-card',
        'data-cubby-card': `${cubby.index}-${card.tier}`
      })
      cg.appendChild(
        elSvg('rect', {
          x: 0,
          y: 0,
          width: card.w,
          height: card.h,
          rx: 1.4,
          fill: card.fill,
          stroke: 'var(--epr-slip-stroke)',
          'stroke-width': 0.85
        })
      )
      cg.appendChild(
        elSvg('rect', {
          x: 1.5,
          y: 3.5,
          width: card.w - 3,
          height: 2.3,
          rx: 0.9,
          fill: 'var(--epr-accent)',
          opacity: card.railOpacity
        })
      )
      cg.appendChild(
        elSvg('rect', {
          x: 1.8,
          y: 8.5,
          width: card.w - 3.6,
          height: 1.4,
          rx: 0.7,
          fill: 'var(--epr-slip-line)',
          opacity: 0.75
        })
      )
      cg.appendChild(
        elSvg('rect', {
          x: 1.8,
          y: 12,
          width: card.w - 4.4,
          height: 1.4,
          rx: 0.7,
          fill: 'var(--epr-slip-line)',
          opacity: 0.5
        })
      )
      slotWrap.appendChild(cg)
      g.appendChild(slotWrap)
    }
    cubbiesLayer.appendChild(g)
  }
}

export function createImportUnboxFlyingSlip(isFailed: boolean, index: number): SVGGElement {
  const g = elSvg('g', {
    class: 'iur-anim iur-slip-fly',
    'data-fly-kind': isFailed ? 'fail' : 'ok',
    'data-fly-idx': index
  }) as SVGGElement
  const w = isFailed ? 32 : 34
  const h = isFailed ? 17 : 19
  const x0 = -w / 2
  const y0 = -h / 2

  g.appendChild(
    elSvg('rect', {
      x: x0,
      y: y0,
      width: w,
      height: h,
      rx: 2.2,
      fill: 'var(--epr-slip-bg)',
      stroke: isFailed ? 'var(--epr-danger)' : 'var(--epr-slip-stroke)',
      'stroke-width': 1
    })
  )
  g.appendChild(
    elSvg('rect', {
      x: x0 + 3.2,
      y: y0 + 3.2,
      width: 2.8,
      height: h - 6.4,
      rx: 1.2,
      fill: isFailed ? 'var(--epr-danger)' : 'var(--epr-accent)'
    })
  )
  const line1W = isFailed ? 14 : 15 + ((index * 5) % 8)
  const line2W = isFailed ? 10 : 10 + ((index * 3) % 7)
  g.appendChild(
    elSvg('rect', {
      x: x0 + 8.5,
      y: y0 + 5,
      width: line1W,
      height: 2.2,
      rx: 1,
      fill: 'var(--epr-slip-line-strong)'
    })
  )
  g.appendChild(
    elSvg('rect', {
      x: x0 + 8.5,
      y: y0 + 10,
      width: line2W,
      height: 1.8,
      rx: 0.9,
      fill: 'var(--epr-slip-line)'
    })
  )
  if (isFailed) {
    g.appendChild(
      elSvg('path', {
        d: `M ${x0 + w - 7} ${y0 + 5} L ${x0 + w - 3.5} ${y0 + 8.5} M ${x0 + w - 3.5} ${y0 + 5} L ${x0 + w - 7} ${y0 + 8.5}`,
        stroke: 'var(--epr-danger)',
        'stroke-width': 1.1,
        'stroke-linecap': 'round'
      })
    )
  }
  g.style.opacity = '0'
  g.style.transform = 'translate(126px, 146px) scale(0.84)'
  return g
}

export type ImportUnboxPlayHost = {
  queryPart: (part: string) => SVGElement | null
  setPartStyle: (part: string, opacity: string, transform?: string) => void
  cubbiesLayer: SVGGElement | null
  flyingLayer: SVGGElement | null
  trackAnim: (
    el: Element | null,
    keyframes: Keyframe[],
    options: KeyframeAnimationOptions
  ) => Animation | null
  scheduleTimeout: (fn: () => void, ms: number) => void
}

export function setImportUnboxShelfCards(
  cubbiesLayer: SVGGElement | null,
  visible: boolean,
  depth: number,
  occupiedCubbies = 12,
  options?: { grayExisting?: boolean; existingOnlyUpTo?: number }
): void {
  if (!cubbiesLayer) return
  const grayExisting = options?.grayExisting === true
  const existingOnlyUpTo = options?.existingOnlyUpTo
  cubbiesLayer.querySelectorAll<SVGElement>('[data-cubby-card]').forEach(el => {
    const raw = el.getAttribute('data-cubby-card') ?? ''
    const [cubbyRaw, tierRaw] = raw.split('-')
    const cubbyIdx = Number(cubbyRaw ?? -1)
    const tier = Number(tierRaw ?? 0)
    const withinCubby = cubbyIdx >= 0 && cubbyIdx < occupiedCubbies
    const withinExisting =
      existingOnlyUpTo == null ? true : cubbyIdx >= 0 && cubbyIdx < existingOnlyUpTo
    const show = visible && withinCubby && withinExisting && tier <= depth
    el.style.opacity = show ? (grayExisting ? '0.42' : '1') : '0'
    el.style.transform = show ? '' : 'translateY(-6px) scaleY(0.84)'
  })
}

export function setImportUnboxFailedStack(
  host: Pick<ImportUnboxPlayHost, 'queryPart' | 'setPartStyle'>,
  visible: boolean,
  failedCount: number
): void {
  const show = visible && failedCount > 0
  host.setPartStyle('failed-shadow', show ? '0.82' : '0', show ? 'scale(1)' : 'scale(0.6)')
  for (let i = 0; i < 3; i += 1) {
    const el = host.queryPart(`fail-stack-${i}`)
    if (!el) continue
    el.style.opacity = show ? '1' : '0'
    el.style.transform = show ? '' : 'translateY(-10px) scale(0.92)'
  }
  host.setPartStyle(
    'failed-tag',
    show ? '1' : '0',
    show ? 'translateY(0px) scale(1)' : 'translateY(6px) scale(0.96)'
  )
}

export function applyImportUnboxSealedState(host: ImportUnboxPlayHost): void {
  const m = IMPORT_UNBOX_FLAP_MATRICES
  host.setPartStyle('parcel-assembly', '1', 'translate(0px, 0px) scaleY(1)')
  host.setPartStyle('ground-shadow', '0.96', 'scale(1)')
  host.setPartStyle('cavity', '0', 'translate(0px, 0px)')
  host.setPartStyle('inner-stack', '1', 'translate(0px, 0px)')
  host.setPartStyle('flap-bl-in', '0', m.blInner[2])
  host.setPartStyle('flap-bl-out', '1', m.blOuter[2])
  host.setPartStyle('flap-fr-out', '1', m.frOuter[3])
  host.setPartStyle('flap-br-in', '0', m.brInner[3])
  host.setPartStyle('flap-br-out', '1', m.brOuter[3])
  host.setPartStyle('flap-fl-out', '1', m.flOuter[4])
  host.setPartStyle('seam-crease', '1', 'scaleX(1)')
  host.setPartStyle('tape-top', '1', 'scaleX(1)')
  host.setPartStyle('tape-tongue', '1', 'scaleY(1)')
  host.setPartStyle('tape-curl', '0', 'translate(0px, 0px) rotate(0deg) scale(0.7)')
  host.setPartStyle('shelf-settled-glow', '0')
  setImportUnboxShelfCards(host.cubbiesLayer, false, 0, 0)
  setImportUnboxFailedStack(host, false, 0)
  host.flyingLayer?.replaceChildren()
}

/** 预览封箱：货架灰显「已有」、失败摞落定、箱内抽样露出 */
export function applyImportUnboxPreviewSealed(
  host: ImportUnboxPlayHost,
  existingCount: number,
  failedCount: number,
  sampleCount: number
): void {
  applyImportUnboxSealedState(host)
  const existingCubbies = Math.min(12, Math.max(0, Math.floor(existingCount)))
  const existingDepth: 0 | 1 | 2 | 3 =
    existingCount <= 0 ? 0 : existingCount <= 12 ? 1 : existingCount <= 24 ? 2 : 3
  if (existingCubbies > 0) {
    setImportUnboxShelfCards(host.cubbiesLayer, true, existingDepth, existingCubbies, {
      grayExisting: true,
      existingOnlyUpTo: existingCubbies
    })
  }
  setImportUnboxFailedStack(host, true, failedCount)
  // 箱内抽样：抬高 inner-stack 透明度作「卡片面露出」
  if (sampleCount > 0) {
    host.setPartStyle('inner-stack', '1', 'translate(0px, 0px)')
    host.setPartStyle('cavity', '0.35', 'translate(0px, 0px)')
  }
}

export function applyImportUnboxSettledVisual(
  host: ImportUnboxPlayHost,
  sampling: ImportUnboxSampling,
  failedCount: number
): void {
  const m = IMPORT_UNBOX_FLAP_MATRICES
  host.setPartStyle('parcel-assembly', '1', 'translate(0px, 0px) scaleY(1)')
  host.setPartStyle('ground-shadow', '0.86', 'scale(0.97)')
  host.setPartStyle('cavity', '1', 'translate(0px, 0px)')
  host.setPartStyle('inner-stack', '0', 'translate(0px, 12px)')
  host.setPartStyle('flap-bl-in', '1', m.blInner[0])
  host.setPartStyle('flap-bl-out', '0', m.blOuter[0])
  host.setPartStyle('flap-fr-out', '1', m.frOuter[0])
  host.setPartStyle('flap-br-in', '1', m.brInner[0])
  host.setPartStyle('flap-br-out', '0', m.brOuter[0])
  host.setPartStyle('flap-fl-out', '1', m.flOuter[0])
  host.setPartStyle('seam-crease', '0', 'scaleX(0)')
  host.setPartStyle('tape-top', '0', 'scaleX(0)')
  host.setPartStyle('tape-tongue', '0', 'scaleY(0)')
  host.setPartStyle('tape-curl', '0', 'translate(-70px, -36px) rotate(-42deg) scale(0.8)')
  host.setPartStyle('shelf-settled-glow', '0')
  setImportUnboxShelfCards(
    host.cubbiesLayer,
    true,
    sampling.shelfFillDepth,
    sampling.occupiedCubbies
  )
  setImportUnboxFailedStack(host, true, failedCount)
  host.flyingLayer?.replaceChildren()
}

/** 撤销终态 = 封箱（货架/失败摞清空）；可关弹窗 */
export function applyImportUnboxUndoneBox(host: ImportUnboxPlayHost): void {
  applyImportUnboxSealedState(host)
}

/** 导入中 reduced-motion 静态态：箱盖已开 + 静态书架（无循环飞片） */
export function applyImportUnboxImportingStatic(host: ImportUnboxPlayHost): void {
  const m = IMPORT_UNBOX_FLAP_MATRICES
  host.setPartStyle('parcel-assembly', '1', 'translate(0px, 0px) scaleY(1)')
  host.setPartStyle('ground-shadow', '0.88', 'scale(0.98)')
  host.setPartStyle('cavity', '1', 'translate(0px, 0px)')
  host.setPartStyle('inner-stack', '0.68', 'translate(0px, 4px)')
  host.setPartStyle('flap-bl-in', '1', m.blInner[0])
  host.setPartStyle('flap-bl-out', '0', m.blOuter[0])
  host.setPartStyle('flap-fr-out', '1', m.frOuter[0])
  host.setPartStyle('flap-br-in', '1', m.brInner[0])
  host.setPartStyle('flap-br-out', '0', m.brOuter[0])
  host.setPartStyle('flap-fl-out', '1', m.flOuter[0])
  host.setPartStyle('seam-crease', '0', 'scaleX(0)')
  host.setPartStyle('tape-top', '0', 'scaleX(0)')
  host.setPartStyle('tape-tongue', '0', 'scaleY(0)')
  host.setPartStyle('tape-curl', '0', 'translate(-70px, -36px) rotate(-42deg) scale(0.8)')
  host.setPartStyle('shelf-settled-glow', '0')
  setImportUnboxShelfCards(host.cubbiesLayer, true, 1, 12)
  setImportUnboxFailedStack(host, false, 0)
  host.flyingLayer?.replaceChildren()
}

/**
 * 导入进行中持续上架循环动画（纯 SVG + WAAPI，仅 transform/opacity，零 JS 量测）：
 * 1) 撕胶带 + 开箱盖一次（0–580ms）；
 * 2) 12 张书卡按抛物线以 iterations: Infinity 持续从箱口飞入 12 个书架格口（书架满架后仍不停扔书）；
 * 3) 书架格口逐层填满，直至宿主切换到完成/已取消态取消循环。
 */
export function playImportUnboxImportingLoop(host: ImportUnboxPlayHost): void {
  const m = IMPORT_UNBOX_FLAP_MATRICES
  applyImportUnboxSealedState(host)

  host.trackAnim(
    host.queryPart('tape-tongue'),
    [
      { opacity: 1, transform: 'scaleY(1)' },
      { opacity: 0.9, transform: 'scaleY(0.25)', offset: 0.72 },
      { opacity: 0, transform: 'scaleY(0)' }
    ],
    { delay: 40, duration: 110, easing: EASE_STD }
  )
  host.trackAnim(
    host.queryPart('tape-top'),
    [
      { opacity: 1, transform: 'scaleX(1)' },
      { opacity: 0.95, transform: 'scaleX(0.18)', offset: 0.82 },
      { opacity: 0, transform: 'scaleX(0)' }
    ],
    { delay: 110, duration: 190, easing: EASE_EMP }
  )
  host.trackAnim(
    host.queryPart('tape-curl'),
    [
      { opacity: 0, transform: 'translate(4px, 4px) rotate(12deg) scale(0.7)' },
      {
        opacity: 0.94,
        transform: 'translate(-22px, -16px) rotate(-14deg) scale(1)',
        offset: 0.42
      },
      {
        opacity: 0.85,
        transform: 'translate(-66px, -36px) rotate(-32deg) scale(0.96)',
        offset: 0.78
      },
      { opacity: 0, transform: 'translate(-88px, -44px) rotate(-46deg) scale(0.75)' }
    ],
    { delay: 100, duration: 220, easing: EASE_EMP }
  )
  host.trackAnim(
    host.queryPart('seam-crease'),
    [
      { opacity: 1, transform: 'scaleX(1)' },
      { opacity: 0, transform: 'scaleX(0)' }
    ],
    { delay: 220, duration: 90, easing: EASE_STD }
  )

  host.trackAnim(
    host.queryPart('flap-fl-out'),
    [
      { opacity: 1, transform: m.flOuter[4] },
      { opacity: 1, transform: m.flOuter[3], offset: 0.22 },
      { opacity: 1, transform: m.flOuter[2], offset: 0.5 },
      { opacity: 1, transform: m.flOuter[1], offset: 0.76 },
      { opacity: 1, transform: m.flOuter[0] }
    ],
    { delay: 260, duration: 200, easing: EASE_EMP }
  )
  host.trackAnim(
    host.queryPart('flap-br-out'),
    [
      { opacity: 1, transform: m.brOuter[3] },
      { opacity: 1, transform: m.brOuter[2], offset: 0.36 },
      { opacity: 1, transform: m.brOuter[1], offset: 0.72 },
      { opacity: 1, transform: m.brOuter[0], offset: 0.96 },
      { opacity: 0, transform: m.brOuter[0] }
    ],
    { delay: 280, duration: 110, easing: EASE_STD }
  )
  host.trackAnim(
    host.queryPart('flap-br-in'),
    [
      { opacity: 0, transform: m.brInner[3] },
      { opacity: 1, transform: m.brInner[3], offset: 0.04 },
      { opacity: 1, transform: m.brInner[2], offset: 0.38 },
      { opacity: 1, transform: m.brInner[1], offset: 0.72 },
      { opacity: 1, transform: m.brInner[0] }
    ],
    { delay: 380, duration: 130, easing: EASE_EMP }
  )
  host.trackAnim(host.queryPart('cavity'), [{ opacity: 0 }, { opacity: 1 }], {
    delay: 320,
    duration: 140,
    easing: EASE_STD
  })
  host.trackAnim(
    host.queryPart('flap-fr-out'),
    [
      { opacity: 1, transform: m.frOuter[3] },
      { opacity: 1, transform: m.frOuter[2], offset: 0.32 },
      { opacity: 1, transform: m.frOuter[1], offset: 0.68 },
      { opacity: 1, transform: m.frOuter[0] }
    ],
    { delay: 360, duration: 180, easing: EASE_EMP }
  )
  host.trackAnim(
    host.queryPart('flap-bl-out'),
    [
      { opacity: 1, transform: m.blOuter[2] },
      { opacity: 1, transform: m.blOuter[1], offset: 0.5 },
      { opacity: 1, transform: m.blOuter[0], offset: 0.95 },
      { opacity: 0, transform: m.blOuter[0] }
    ],
    { delay: 380, duration: 95, easing: EASE_STD }
  )
  host.trackAnim(
    host.queryPart('flap-bl-in'),
    [
      { opacity: 0, transform: m.blInner[2] },
      { opacity: 1, transform: m.blInner[2], offset: 0.05 },
      { opacity: 1, transform: m.blInner[1], offset: 0.52 },
      { opacity: 1, transform: m.blInner[0] }
    ],
    { delay: 465, duration: 115, easing: EASE_EMP }
  )

  host.trackAnim(
    host.queryPart('inner-stack'),
    [
      { opacity: 1, transform: 'translate(0px, 0px)' },
      { opacity: 0.72, transform: 'translate(0px, 4px)', offset: 0.5 },
      { opacity: 1, transform: 'translate(0px, 0px)' }
    ],
    { delay: 560, duration: 1200, iterations: Infinity, easing: EASE_STD }
  )

  const flyingLayer = host.flyingLayer
  if (flyingLayer) {
    flyingLayer.replaceChildren()
    const flightDur = 920
    const staggerMs = 175
    for (let i = 0; i < IMPORT_UNBOX_CUBBIES.length; i += 1) {
      const cubby = IMPORT_UNBOX_CUBBIES[i]
      if (!cubby) continue
      const slip = createImportUnboxFlyingSlip(false, i)
      flyingLayer.appendChild(slip)

      const startX = 126 + ((i % 3) - 1) * 11
      const startY = 144 + (i % 2) * 5
      const liftX = startX + 18 + ((i % 3) - 1) * 8
      const liftY = 48 + (i % 3) * 8
      const midX = (liftX + cubby.cx) * 0.52
      const midY = Math.min(liftY, cubby.cy) - 24 - (i % 2) * 7
      const startRot = -14 + (i % 5) * 6
      const midRot = -8 + (i % 4) * 5
      const endRot = cubby.index % 2 === 0 ? -4 : 4
      const delay = 520 + i * staggerMs

      host.trackAnim(
        slip,
        [
          {
            opacity: 0,
            transform: `translate(${startX}px, ${startY}px) rotate(${startRot}deg) scale(0.84)`
          },
          {
            opacity: 1,
            transform: `translate(${liftX}px, ${liftY}px) rotate(${startRot * 0.5}deg) scale(1)`,
            offset: 0.22
          },
          {
            opacity: 1,
            transform: `translate(${midX}px, ${midY}px) rotate(${midRot}deg) scale(0.96)`,
            offset: 0.56
          },
          {
            opacity: 0.96,
            transform: `translate(${cubby.cx - 8}px, ${cubby.cy - 4}px) rotate(${endRot}deg) scale(0.76)`,
            offset: 0.82
          },
          {
            opacity: 0,
            transform: `translate(${cubby.cx}px, ${cubby.cy + 2}px) rotate(0deg) scale(0.58)`
          }
        ],
        { delay, duration: flightDur, iterations: Infinity, easing: EASE_EMP }
      )

      for (let tier = 1; tier <= 3; tier += 1) {
        const cardEl = host.cubbiesLayer?.querySelector<SVGElement>(
          `[data-cubby-card="${cubby.index}-${tier}"]`
        )
        if (!cardEl) continue
        host.trackAnim(
          cardEl,
          [
            { opacity: 0, transform: 'translateY(-7px) scaleY(0.82)' },
            { opacity: 1, transform: 'translateY(0px) scaleY(1)' }
          ],
          {
            delay: delay + Math.round(flightDur * 0.78) + (tier - 1) * 1850,
            duration: 180,
            easing: EASE_EMP
          }
        )
      }
    }
  }
}

/** 完整拆箱上架序列（总时长 = sampling.totalMs ≤ 2.5s） */
export function playImportUnboxSequence(
  host: ImportUnboxPlayHost,
  sampling: ImportUnboxSampling,
  failedCount: number,
  onComplete: () => void
): void {
  const m = IMPORT_UNBOX_FLAP_MATRICES
  applyImportUnboxSealedState(host)

  host.trackAnim(
    host.queryPart('parcel-assembly'),
    [
      { opacity: 0, transform: 'translate(0px, -28px) scaleY(1.03)', easing: EASE_EMP },
      {
        opacity: 1,
        transform: 'translate(0px, 2.5px) scaleY(0.972)',
        offset: 0.68,
        easing: EASE_STD
      },
      { opacity: 1, transform: 'translate(0px, 0px) scaleY(1)' }
    ],
    { delay: 0, duration: 250 }
  )
  host.trackAnim(
    host.queryPart('ground-shadow'),
    [
      { opacity: 0.28, transform: 'scale(0.76)' },
      { opacity: 1, transform: 'scale(1.04)', offset: 0.68 },
      { opacity: 0.94, transform: 'scale(0.99)' }
    ],
    { delay: 0, duration: 250, easing: EASE_EMP }
  )

  host.trackAnim(
    host.queryPart('tape-tongue'),
    [
      { opacity: 1, transform: 'scaleY(1)' },
      { opacity: 0.9, transform: 'scaleY(0.25)', offset: 0.72 },
      { opacity: 0, transform: 'scaleY(0)' }
    ],
    { delay: 250, duration: 110, easing: EASE_STD }
  )
  host.trackAnim(
    host.queryPart('tape-top'),
    [
      { opacity: 1, transform: 'scaleX(1)' },
      { opacity: 0.95, transform: 'scaleX(0.18)', offset: 0.82 },
      { opacity: 0, transform: 'scaleX(0)' }
    ],
    { delay: 320, duration: 200, easing: EASE_EMP }
  )
  host.trackAnim(
    host.queryPart('tape-curl'),
    [
      { opacity: 0, transform: 'translate(4px, 4px) rotate(12deg) scale(0.7)' },
      {
        opacity: 0.94,
        transform: 'translate(-22px, -16px) rotate(-14deg) scale(1)',
        offset: 0.42
      },
      {
        opacity: 0.85,
        transform: 'translate(-66px, -36px) rotate(-32deg) scale(0.96)',
        offset: 0.78
      },
      { opacity: 0, transform: 'translate(-88px, -44px) rotate(-46deg) scale(0.75)' }
    ],
    { delay: 310, duration: 240, easing: EASE_EMP }
  )
  host.trackAnim(
    host.queryPart('seam-crease'),
    [
      { opacity: 1, transform: 'scaleX(1)' },
      { opacity: 0, transform: 'scaleX(0)' }
    ],
    { delay: 440, duration: 90, easing: EASE_STD }
  )

  host.trackAnim(
    host.queryPart('flap-fl-out'),
    [
      { opacity: 1, transform: m.flOuter[4] },
      { opacity: 1, transform: m.flOuter[3], offset: 0.22 },
      { opacity: 1, transform: m.flOuter[2], offset: 0.5 },
      { opacity: 1, transform: m.flOuter[1], offset: 0.76 },
      { opacity: 1, transform: m.flOuter[0] }
    ],
    { delay: 480, duration: 210, easing: EASE_EMP }
  )
  host.trackAnim(
    host.queryPart('flap-br-out'),
    [
      { opacity: 1, transform: m.brOuter[3] },
      { opacity: 1, transform: m.brOuter[2], offset: 0.36 },
      { opacity: 1, transform: m.brOuter[1], offset: 0.72 },
      { opacity: 1, transform: m.brOuter[0], offset: 0.96 },
      { opacity: 0, transform: m.brOuter[0] }
    ],
    { delay: 500, duration: 110, easing: EASE_STD }
  )
  host.trackAnim(
    host.queryPart('flap-br-in'),
    [
      { opacity: 0, transform: m.brInner[3] },
      { opacity: 1, transform: m.brInner[3], offset: 0.04 },
      { opacity: 1, transform: m.brInner[2], offset: 0.38 },
      { opacity: 1, transform: m.brInner[1], offset: 0.72 },
      { opacity: 1, transform: m.brInner[0] }
    ],
    { delay: 600, duration: 130, easing: EASE_EMP }
  )
  host.trackAnim(host.queryPart('cavity'), [{ opacity: 0 }, { opacity: 1 }], {
    delay: 540,
    duration: 140,
    easing: EASE_STD
  })
  host.trackAnim(
    host.queryPart('flap-fr-out'),
    [
      { opacity: 1, transform: m.frOuter[3] },
      { opacity: 1, transform: m.frOuter[2], offset: 0.32 },
      { opacity: 1, transform: m.frOuter[1], offset: 0.68 },
      { opacity: 1, transform: m.frOuter[0] }
    ],
    { delay: 590, duration: 190, easing: EASE_EMP }
  )
  host.trackAnim(
    host.queryPart('flap-bl-out'),
    [
      { opacity: 1, transform: m.blOuter[2] },
      { opacity: 1, transform: m.blOuter[1], offset: 0.5 },
      { opacity: 1, transform: m.blOuter[0], offset: 0.95 },
      { opacity: 0, transform: m.blOuter[0] }
    ],
    { delay: 610, duration: 95, easing: EASE_STD }
  )
  host.trackAnim(
    host.queryPart('flap-bl-in'),
    [
      { opacity: 0, transform: m.blInner[2] },
      { opacity: 1, transform: m.blInner[2], offset: 0.05 },
      { opacity: 1, transform: m.blInner[1], offset: 0.52 },
      { opacity: 1, transform: m.blInner[0] }
    ],
    { delay: 695, duration: 115, easing: EASE_EMP }
  )

  host.trackAnim(
    host.queryPart('parcel-assembly'),
    [
      { transform: 'translate(0px, 0px) scaleY(1)' },
      { transform: 'translate(0px, 1.5px) scaleY(0.988)', offset: 0.45 },
      { transform: 'translate(0px, 0px) scaleY(1)' }
    ],
    { delay: 700, duration: 140, easing: EASE_STD }
  )
  host.trackAnim(
    host.queryPart('inner-stack'),
    [
      { opacity: 1, transform: 'translate(0px, 0px)' },
      { opacity: 0.72, transform: 'translate(0px, 5px)', offset: 0.55 },
      { opacity: 0, transform: 'translate(0px, 12px)' }
    ],
    { delay: 820, duration: 980, easing: EASE_STD }
  )

  const flyingLayer = host.flyingLayer
  if (flyingLayer) {
    flyingLayer.replaceChildren()
    const totalCards = sampling.sampledSuccessCards
    const waves = 4
    const perWave = Math.max(1, Math.ceil(totalCards / waves))
    const waveStarts = totalCards > 12 ? [760, 990, 1220, 1450] : [780, 1020, 1260, 1500]
    const intraStagger = totalCards > 12 ? 32 : 44
    const flightDur = totalCards > 12 ? 410 : 440
    const cubbyArrival: Array<number | null> = new Array(12).fill(null)

    for (let i = 0; i < totalCards; i += 1) {
      const wave = Math.floor(i / perWave)
      const idxInWave = i % perWave
      const delay =
        (waveStarts[Math.min(wave, waveStarts.length - 1)] ?? 780) + idxInWave * intraStagger
      const cubbyIdx = i < 12 ? i : (i - 12) * 3 + 1
      const cubby = IMPORT_UNBOX_CUBBIES[cubbyIdx]
      if (!cubby) continue
      const slip = createImportUnboxFlyingSlip(false, i)
      flyingLayer.appendChild(slip)

      const startX = 126 + ((i % 3) - 1) * 11
      const startY = 144 + (i % 2) * 5
      const liftX = startX + 18 + (idxInWave - 1) * 8
      const liftY = 48 + (i % 3) * 8
      const midX = (liftX + cubby.cx) * 0.52
      const midY = Math.min(liftY, cubby.cy) - 24 - (i % 2) * 7
      const startRot = -14 + (i % 5) * 6
      const midRot = -8 + (i % 4) * 5
      const endRot = cubby.index % 2 === 0 ? -4 : 4

      host.trackAnim(
        slip,
        [
          {
            opacity: 0,
            transform: `translate(${startX}px, ${startY}px) rotate(${startRot}deg) scale(0.84)`
          },
          {
            opacity: 1,
            transform: `translate(${liftX}px, ${liftY}px) rotate(${startRot * 0.5}deg) scale(1)`,
            offset: 0.24
          },
          {
            opacity: 1,
            transform: `translate(${midX}px, ${midY}px) rotate(${midRot}deg) scale(0.96)`,
            offset: 0.62
          },
          {
            opacity: 0.96,
            transform: `translate(${cubby.cx - 8}px, ${cubby.cy - 4}px) rotate(${endRot}deg) scale(0.76)`,
            offset: 0.88
          },
          {
            opacity: 0,
            transform: `translate(${cubby.cx}px, ${cubby.cy + 2}px) rotate(0deg) scale(0.58)`
          }
        ],
        { delay, duration: flightDur, easing: EASE_EMP }
      )

      const landTime = delay + Math.round(flightDur * 0.82)
      const prev = cubbyArrival[cubbyIdx] ?? null
      if (prev === null || landTime < prev) {
        cubbyArrival[cubbyIdx] = landTime
      }
    }

    for (let c = 0; c < sampling.occupiedCubbies; c += 1) {
      const baseArrive = cubbyArrival[c] ?? 1200 + c * 45
      for (let tier = 1; tier <= sampling.shelfFillDepth; tier += 1) {
        const cardEl = host.cubbiesLayer?.querySelector<SVGElement>(
          `[data-cubby-card="${c}-${tier}"]`
        )
        if (!cardEl) continue
        host.trackAnim(
          cardEl,
          [
            { opacity: 0, transform: 'translateY(-7px) scaleY(0.82)' },
            { opacity: 1, transform: 'translateY(0px) scaleY(1)' }
          ],
          { delay: baseArrive + (tier - 1) * 85, duration: 165, easing: EASE_EMP }
        )
      }
    }

    if (failedCount > 0) {
      const failDelays = [1280, 1410, 1540]
      const failFlightDur = 390
      host.trackAnim(
        host.queryPart('failed-shadow'),
        [
          { opacity: 0, transform: 'scale(0.55)' },
          { opacity: 0.82, transform: 'scale(1)' }
        ],
        { delay: 1580, duration: 240, easing: EASE_EMP }
      )
      for (let f = 0; f < 3; f += 1) {
        const slip = createImportUnboxFlyingSlip(true, f)
        flyingLayer.appendChild(slip)
        const target = IMPORT_UNBOX_FAIL_LANDINGS[f]!
        const delay = failDelays[f]!
        host.trackAnim(
          slip,
          [
            {
              opacity: 0,
              transform: `translate(${132 + f * 4}px, 144px) rotate(-10deg) scale(0.84)`
            },
            {
              opacity: 1,
              transform: `translate(${156 + f * 5}px, 78px) rotate(-7deg) scale(0.98)`,
              offset: 0.32
            },
            {
              opacity: 1,
              transform: `translate(${216 + f * 4}px, 118px) rotate(${target.rot * 1.4}deg) scale(0.96)`,
              offset: 0.68
            },
            {
              opacity: 0.92,
              transform: `translate(${target.x}px, ${target.y - 4}px) rotate(${target.rot}deg) scale(0.95)`,
              offset: 0.9
            },
            {
              opacity: 0,
              transform: `translate(${target.x}px, ${target.y}px) rotate(${target.rot}deg) scale(0.92)`
            }
          ],
          { delay, duration: failFlightDur, easing: EASE_EMP }
        )
        const stackCard = host.queryPart(`fail-stack-${f}`)
        if (stackCard) {
          host.trackAnim(
            stackCard,
            [
              { opacity: 0, transform: 'translateY(-8px) scale(0.92)' },
              { opacity: 1, transform: 'translateY(0px) scale(1)' }
            ],
            {
              delay: delay + Math.round(failFlightDur * 0.84),
              duration: 150,
              easing: EASE_EMP
            }
          )
        }
      }
      host.trackAnim(
        host.queryPart('failed-tag'),
        [
          { opacity: 0, transform: 'translateY(6px) scale(0.96)' },
          { opacity: 1, transform: 'translateY(0px) scale(1)' }
        ],
        { delay: 1920, duration: 220, easing: EASE_EMP }
      )
    }
  }

  host.trackAnim(
    host.queryPart('shelf-settled-glow'),
    [{ opacity: 0 }, { opacity: 0.45, offset: 0.45 }, { opacity: 0 }],
    { delay: Math.max(0, sampling.totalMs - 340), duration: 340, easing: EASE_STD }
  )

  host.scheduleTimeout(onComplete, sampling.totalMs)
}

/**
 * 撤销倒放：货架卡按上架逆序飞回箱内（抽样数同上架）→ 箱盖倒序合上 → 胶带贴回。
 * 总时长 ≤ 上架 totalMs；终态由本函数切封箱后再 onComplete。
 */
export function playImportUnboxUndoRetract(
  host: ImportUnboxPlayHost,
  sampling: ImportUnboxSampling,
  failedCount: number,
  onComplete: () => void
): void {
  const m = IMPORT_UNBOX_FLAP_MATRICES
  const totalMs = resolveImportUnboxUndoTotalMs(sampling)
  const flyingLayer = host.flyingLayer
  if (flyingLayer) {
    flyingLayer.replaceChildren()
  }

  // 失败摞先收（不假装另走成功路径）
  if (failedCount > 0) {
    host.trackAnim(
      host.queryPart('failed-tag'),
      [
        { opacity: 1, transform: 'translateY(0px) scale(1)' },
        { opacity: 0, transform: 'translateY(4px) scale(0.96)' }
      ],
      { delay: 0, duration: 140, easing: EASE_STD }
    )
    host.trackAnim(host.queryPart('failed-shadow'), [{ opacity: 0.82 }, { opacity: 0 }], {
      delay: 0,
      duration: 140,
      easing: EASE_STD
    })
    for (let i = 0; i < 3; i += 1) {
      const el = host.queryPart(`fail-stack-${i}`)
      if (!el) continue
      host.trackAnim(
        el,
        [
          { opacity: 1, transform: 'translateY(0px) scale(1)' },
          { opacity: 0, transform: 'translateY(-4px) scale(0.92)' }
        ],
        { delay: i * 28, duration: 140, easing: EASE_STD }
      )
    }
  }

  const totalCards = sampling.sampledSuccessCards
  const waves = 4
  const perWave = Math.max(1, Math.ceil(Math.max(totalCards, 1) / waves))
  const waveStarts = totalCards > 12 ? [40, 180, 320, 460] : [60, 220, 380, 540]
  const intraStagger = totalCards > 12 ? 28 : 38
  const flightDur = totalCards > 12 ? 360 : 390

  // 货架卡脊按上架逆序收回；飞片同抽样数回箱口
  for (let rev = 0; rev < totalCards; rev += 1) {
    const i = totalCards - 1 - rev
    const wave = Math.floor(rev / perWave)
    const idxInWave = rev % perWave
    const delay =
      (waveStarts[Math.min(wave, waveStarts.length - 1)] ?? 60) + idxInWave * intraStagger
    const cubbyIdx = i < 12 ? i : (i - 12) * 3 + 1
    const cubby = IMPORT_UNBOX_CUBBIES[cubbyIdx]
    if (!cubby) continue

    for (let tier = sampling.shelfFillDepth; tier >= 1; tier -= 1) {
      const cardEl = host.cubbiesLayer?.querySelector<SVGElement>(
        `[data-cubby-card="${cubbyIdx}-${tier}"]`
      )
      if (!cardEl) continue
      const opacityNow = Number(getComputedStyle(cardEl).opacity) || 0
      if (opacityNow <= 0.01) continue
      host.trackAnim(
        cardEl,
        [
          { opacity: opacityNow, transform: 'translateY(0px) scaleY(1)' },
          { opacity: 0, transform: 'translateY(-6px) scaleY(0.84)' }
        ],
        { delay, duration: 120, easing: EASE_STD }
      )
    }

    if (!flyingLayer) continue
    const slip = createImportUnboxFlyingSlip(false, i)
    flyingLayer.appendChild(slip)

    const endX = 126 + ((i % 3) - 1) * 11
    const endY = 144 + (i % 2) * 5
    const liftX = cubby.cx - 18 - (idxInWave - 1) * 6
    const liftY = 48 + (i % 3) * 8
    const midX = (liftX + endX) * 0.52
    const midY = Math.min(liftY, endY) - 20 - (i % 2) * 6
    const startRot = cubby.index % 2 === 0 ? -4 : 4
    const midRot = -8 + (i % 4) * 5
    const endRot = -14 + (i % 5) * 6

    host.trackAnim(
      slip,
      [
        {
          opacity: 0,
          transform: `translate(${cubby.cx}px, ${cubby.cy + 2}px) rotate(0deg) scale(0.58)`
        },
        {
          opacity: 0.96,
          transform: `translate(${cubby.cx - 8}px, ${cubby.cy - 4}px) rotate(${startRot}deg) scale(0.76)`,
          offset: 0.12
        },
        {
          opacity: 1,
          transform: `translate(${midX}px, ${midY}px) rotate(${midRot}deg) scale(0.96)`,
          offset: 0.42
        },
        {
          opacity: 1,
          transform: `translate(${liftX}px, ${liftY}px) rotate(${endRot * 0.5}deg) scale(1)`,
          offset: 0.72
        },
        {
          opacity: 0,
          transform: `translate(${endX}px, ${endY}px) rotate(${endRot}deg) scale(0.84)`
        }
      ],
      { delay: delay + 40, duration: flightDur, easing: EASE_EMP }
    )
  }

  // 箱内堆叠回升（卡片回箱后）
  const stackDelay = totalCards > 0 ? 420 : 80
  host.trackAnim(
    host.queryPart('inner-stack'),
    [
      { opacity: 0, transform: 'translate(0px, 12px)' },
      { opacity: 0.72, transform: 'translate(0px, 5px)', offset: 0.4 },
      { opacity: 1, transform: 'translate(0px, 0px)' }
    ],
    { delay: stackDelay, duration: 420, easing: EASE_STD }
  )

  // 箱盖倒序合上（相对上架开盖）
  const flapBase = Math.min(720, Math.max(480, totalMs - 900))
  host.trackAnim(
    host.queryPart('flap-bl-in'),
    [
      { opacity: 1, transform: m.blInner[0] },
      { opacity: 1, transform: m.blInner[1], offset: 0.48 },
      { opacity: 1, transform: m.blInner[2], offset: 0.92 },
      { opacity: 0, transform: m.blInner[2] }
    ],
    { delay: flapBase, duration: 115, easing: EASE_EMP }
  )
  host.trackAnim(
    host.queryPart('flap-bl-out'),
    [
      { opacity: 0, transform: m.blOuter[0] },
      { opacity: 1, transform: m.blOuter[0], offset: 0.05 },
      { opacity: 1, transform: m.blOuter[1], offset: 0.5 },
      { opacity: 1, transform: m.blOuter[2] }
    ],
    { delay: flapBase + 20, duration: 95, easing: EASE_STD }
  )
  host.trackAnim(
    host.queryPart('flap-fr-out'),
    [
      { opacity: 1, transform: m.frOuter[0] },
      { opacity: 1, transform: m.frOuter[1], offset: 0.32 },
      { opacity: 1, transform: m.frOuter[2], offset: 0.68 },
      { opacity: 1, transform: m.frOuter[3] }
    ],
    { delay: flapBase + 40, duration: 170, easing: EASE_EMP }
  )
  host.trackAnim(
    host.queryPart('flap-br-in'),
    [
      { opacity: 1, transform: m.brInner[0] },
      { opacity: 1, transform: m.brInner[1], offset: 0.28 },
      { opacity: 1, transform: m.brInner[2], offset: 0.62 },
      { opacity: 1, transform: m.brInner[3], offset: 0.92 },
      { opacity: 0, transform: m.brInner[3] }
    ],
    { delay: flapBase + 70, duration: 130, easing: EASE_EMP }
  )
  host.trackAnim(
    host.queryPart('flap-br-out'),
    [
      { opacity: 0, transform: m.brOuter[0] },
      { opacity: 1, transform: m.brOuter[0], offset: 0.04 },
      { opacity: 1, transform: m.brOuter[1], offset: 0.36 },
      { opacity: 1, transform: m.brOuter[2], offset: 0.72 },
      { opacity: 1, transform: m.brOuter[3] }
    ],
    { delay: flapBase + 90, duration: 110, easing: EASE_STD }
  )
  host.trackAnim(
    host.queryPart('flap-fl-out'),
    [
      { opacity: 1, transform: m.flOuter[0] },
      { opacity: 1, transform: m.flOuter[1], offset: 0.24 },
      { opacity: 1, transform: m.flOuter[2], offset: 0.5 },
      { opacity: 1, transform: m.flOuter[3], offset: 0.78 },
      { opacity: 1, transform: m.flOuter[4] }
    ],
    { delay: flapBase + 110, duration: 190, easing: EASE_EMP }
  )
  host.trackAnim(host.queryPart('cavity'), [{ opacity: 1 }, { opacity: 0 }], {
    delay: flapBase + 80,
    duration: 160,
    easing: EASE_STD
  })

  // 胶带贴回
  const tapeBase = Math.min(flapBase + 280, totalMs - 420)
  host.trackAnim(
    host.queryPart('seam-crease'),
    [
      { opacity: 0, transform: 'scaleX(0)' },
      { opacity: 1, transform: 'scaleX(1)' }
    ],
    { delay: tapeBase, duration: 90, easing: EASE_STD }
  )
  host.trackAnim(
    host.queryPart('tape-curl'),
    [
      { opacity: 0, transform: 'translate(-88px, -44px) rotate(-46deg) scale(0.75)' },
      {
        opacity: 0.85,
        transform: 'translate(-66px, -36px) rotate(-32deg) scale(0.96)',
        offset: 0.22
      },
      {
        opacity: 0.94,
        transform: 'translate(-22px, -16px) rotate(-14deg) scale(1)',
        offset: 0.58
      },
      { opacity: 0, transform: 'translate(4px, 4px) rotate(12deg) scale(0.7)' }
    ],
    { delay: tapeBase + 20, duration: 220, easing: EASE_EMP }
  )
  host.trackAnim(
    host.queryPart('tape-top'),
    [
      { opacity: 0, transform: 'scaleX(0)' },
      { opacity: 0.95, transform: 'scaleX(0.18)', offset: 0.18 },
      { opacity: 1, transform: 'scaleX(1)' }
    ],
    { delay: tapeBase + 40, duration: 200, easing: EASE_EMP }
  )
  host.trackAnim(
    host.queryPart('tape-tongue'),
    [
      { opacity: 0, transform: 'scaleY(0)' },
      { opacity: 0.9, transform: 'scaleY(0.25)', offset: 0.28 },
      { opacity: 1, transform: 'scaleY(1)' }
    ],
    { delay: tapeBase + 120, duration: 140, easing: EASE_STD }
  )
  host.trackAnim(
    host.queryPart('ground-shadow'),
    [
      { opacity: 0.86, transform: 'scale(0.97)' },
      { opacity: 0.96, transform: 'scale(1)' }
    ],
    { delay: tapeBase + 80, duration: 200, easing: EASE_STD }
  )

  host.scheduleTimeout(() => {
    applyImportUnboxSealedState(host)
    onComplete()
  }, totalMs)
}
