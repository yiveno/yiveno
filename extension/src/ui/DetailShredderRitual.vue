<script setup lang="ts">
/**
 * 详情页单条删除 · 底部碎纸机仪式（用户定版：真实内容零偏移零缩放直接喂入）。
 * - 碎纸全程真实整页内容零偏移、零缩放，不替换假卡片；顶栏与返回箭头全程静止。
 * - 碎纸机从页面下方弹出停在视口底部（后唇 z=sticky+8 在内容后 → 真实内容 z=sticky+10 → 前脸与透明仓 z=sticky+12）。
 * - 机子停稳后，真实内容像页面滚动一样匀速向下移动喂入机器，在进纸口前唇处逐行 clip-path 裁切消失，
 *   机口下方同步以 4 相位全宽切出 7-9px 真实文本细丝（批注先喂、标题最后）垂落堆积，入堆销毁零活 DOM。
 * - 长内容喂速自适应，总时长上限 1.8s；API 失败立即停喂、内容滚回原位恢复 + 红错；动画关 / RM 直达。
 */
import { nextTick, onBeforeUnmount, ref, useTemplateRef, watch } from 'vue'

import {
  buildDetailSheetTextBands,
  computeDetailChamberStripGeometry,
  pickBandAtProgress,
  spawnDetailPaperStrip,
  type DetailShredSheetInput
} from '@/ui/delete-shredder-detail-play'
import {
  DELETE_SHREDDER_EASE_EMP,
  DELETE_SHREDDER_EASE_STD,
  DETAIL_LONG_TOTAL_CAP_MS,
  deterministicUnit
} from '@/ui/delete-shredder-ritual-physics'
import { interfaceAnimationEnabled } from '@/ui/interface-animation'
import '@/ui/delete-shredder-ritual.css'

defineOptions({ name: 'DetailShredderRitual' })

const props = defineProps<{
  active: boolean
  /** API 已成功：演完进空状态；未决时并行等 settle；失败时停喂滚回原位 */
  apiOutcome: 'pending' | 'success' | 'failure'
  sheet: DetailShredSheetInput
  skipLabel: string
  hasNotes: boolean
  /** 真实页面可碎内容元素（标题行 / 来源行 / 正文卡含批注区）；零偏移零缩放直接驱动 */
  contentTargets?: readonly HTMLElement[]
}>()

const emit = defineEmits<{
  done: []
  restored: []
  skip: []
}>()

const backDockRef = useTemplateRef<HTMLElement>('backDockRef')
const dockRef = useTemplateRef<HTMLElement>('dockRef')
const chassisRef = useTemplateRef<HTMLElement>('chassisRef')
const slotShadowRef = useTemplateRef<HTMLElement>('slotShadowRef')
const chamberRef = useTemplateRef<HTMLElement>('chamberRef')
const pileLayerRef = useTemplateRef<HTMLElement>('pileLayerRef')
const pileClusterBackRef = useTemplateRef<SVGGElement>('pileClusterBackRef')
const pileClusterFrontRef = useTemplateRef<SVGGElement>('pileClusterFrontRef')
const pileKraftAccentsRef = useTemplateRef<SVGGElement>('pileKraftAccentsRef')
const ledRef = useTemplateRef<HTMLElement>('ledRef')
const statusLabelRef = useTemplateRef<HTMLElement>('statusLabelRef')
const skipRef = useTemplateRef<HTMLButtonElement>('skipRef')

const showSkip = ref(false)
const dockBoundsStyle = ref<Record<string, string>>({})
const skipBoundsStyle = ref<Record<string, string>>({})

type MeasuredTarget = {
  el: HTMLElement
  top: number
  bottom: number
  height: number
  prevTransform: string
  prevClipPath: string
  prevWillChange: string
  prevPosition: string
  prevZIndex: string
}

let abort: AbortController | null = null
let capTimer = 0
let activeTimers: number[] = []
let activeAnims: Animation[] = []
let activeRaf = 0
let pileSvgBuilt = false
let ritualFinished = false
let measuredTargets: MeasuredTarget[] = []

const DOCK_SLOT_FROM_BOTTOM_PX = 167
const PILE_FULL_HEIGHT_PX = 118

function trackTimer(fn: () => void, ms: number): number {
  const id = window.setTimeout(fn, ms)
  activeTimers.push(id)
  return id
}

function trackAnim(el: Element, keyframes: Keyframe[], opts: KeyframeAnimationOptions): Animation {
  const a = el.animate(keyframes, { fill: 'forwards', ...opts })
  activeAnims.push(a)
  return a
}

/** 恢复真实内容元素的内联样式（零偏移零缩放还原） */
function restoreTargetElements(): void {
  for (const t of measuredTargets) {
    t.el.style.transform = t.prevTransform
    t.el.style.clipPath = t.prevClipPath
    t.el.style.willChange = t.prevWillChange
    t.el.style.position = t.prevPosition
    t.el.style.zIndex = t.prevZIndex
  }
  measuredTargets = []
}

function clearRuntime(preserveShreddedTargets = false): void {
  if (abort) {
    abort.abort()
    abort = null
  }
  if (capTimer) {
    window.clearTimeout(capTimer)
    capTimer = 0
  }
  for (const id of activeTimers) {
    window.clearTimeout(id)
  }
  activeTimers = []
  if (activeRaf) {
    window.cancelAnimationFrame(activeRaf)
    activeRaf = 0
  }
  for (const a of activeAnims) {
    try {
      a.cancel()
    } catch {
      // ignore
    }
  }
  activeAnims = []
  showSkip.value = false
  if (chamberRef.value) chamberRef.value.innerHTML = ''
  if (!preserveShreddedTargets) {
    restoreTargetElements()
  }
}

function setLed(mode: 'idle' | 'active' | 'settle' | 'error'): void {
  const led = ledRef.value
  const label = statusLabelRef.value
  if (led) {
    led.classList.remove('dsr-detail-led--active', 'dsr-detail-led--error')
    if (mode === 'active' || mode === 'settle') {
      led.classList.add('dsr-detail-led--active')
    } else if (mode === 'error') {
      led.classList.add('dsr-detail-led--error')
    }
  }
  if (label) {
    label.textContent =
      mode === 'active'
        ? 'FEEDING'
        : mode === 'error'
          ? 'JAM / ERR'
          : mode === 'settle'
            ? 'DONE'
            : 'READY'
  }
}

/** 一次性构建透明仓静态细丝簇 SVG（两层微倾 7.8px 细丝 + 批注牛皮纸暖色丝簇，零活 DOM 累加） */
function ensureStaticPileSvg(): void {
  if (pileSvgBuilt) return
  const back = pileClusterBackRef.value
  const front = pileClusterFrontRef.value
  const kraft = pileKraftAccentsRef.value
  if (!back || !front || !kraft) return
  pileSvgBuilt = true

  const NS = 'http://www.w3.org/2000/svg'
  const mk = (tag: string, attrs: Record<string, string | number>) => {
    const n = document.createElementNS(NS, tag)
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v))
    return n
  }

  const populateLayer = (
    parent: SVGGElement,
    count: number,
    seedBase: number,
    isFront: boolean
  ) => {
    parent.innerHTML = ''
    const step = 460 / count
    for (let i = 0; i < count; i++) {
      const u1 = deterministicUnit(seedBase + i * 17 + 5)
      const u2 = deterministicUnit(seedBase + i * 29 + 11)
      const u3 = deterministicUnit(seedBase + i * 43 + 3)
      const cx = i * step + (u1 - 0.5) * 4.5
      const normX = (cx / 460) * 2 - 1
      const arch = (1 - normX * normX * 0.45) * 14
      const topY = Math.round((isFront ? 22 : 16) - arch + u2 * 14)
      const angle = Number(((u3 * 2 - 1) * (isFront ? 5.2 : 6.4)).toFixed(2))
      const w = isFront ? 7.8 : 7.6
      const h = PILE_FULL_HEIGHT_PX - topY + 12

      const g = mk('g', {
        transform: `rotate(${angle} ${(cx + w / 2).toFixed(1)} ${topY + 24})`
      })
      g.appendChild(
        mk('rect', {
          x: cx.toFixed(1),
          y: topY,
          width: w,
          height: h,
          rx: 0.7,
          fill: i % 2 === 0 ? 'var(--dsr-strip-bg)' : 'var(--dsr-strip-bg-alt)',
          stroke: 'var(--dsr-strip-edge)',
          'stroke-width': isFront ? 0.65 : 0.55,
          opacity: isFront ? 0.98 : 0.88
        })
      )
      if (isFront) {
        const markY1 = topY + 8 + Math.round(u1 * 14)
        const markY2 = markY1 + 11 + Math.round(u2 * 10)
        g.appendChild(
          mk('line', {
            x1: (cx + 1.6).toFixed(1),
            y1: markY1,
            x2: (cx + w - 1.6).toFixed(1),
            y2: markY1,
            stroke: 'var(--dsr-strip-ink-muted)',
            'stroke-width': 1.15,
            opacity: 0.34
          })
        )
        if (markY2 < 112) {
          g.appendChild(
            mk('line', {
              x1: (cx + 1.8).toFixed(1),
              y1: markY2,
              x2: (cx + w - 2.1).toFixed(1),
              y2: markY2,
              stroke: 'var(--dsr-strip-ink-muted)',
              'stroke-width': 1.05,
              opacity: 0.26
            })
          )
        }
      }
      parent.appendChild(g)
    }
  }

  populateLayer(back, 46, 101, false)
  populateLayer(front, 54, 307, true)

  kraft.innerHTML = ''
  const kraftXs = [36, 94, 152, 206, 264, 318, 374, 424]
  kraftXs.forEach((kx, idx) => {
    const u1 = deterministicUnit(509 + idx * 23)
    const u2 = deterministicUnit(613 + idx * 19)
    const topY = Math.round(14 + u1 * 15)
    const angle = Number(((u2 * 2 - 1) * 5.6).toFixed(2))
    const g = mk('g', { transform: `rotate(${angle} ${kx + 4} ${topY + 24})` })
    g.appendChild(
      mk('rect', {
        x: kx,
        y: topY,
        width: 7.8,
        height: PILE_FULL_HEIGHT_PX - topY + 10,
        rx: 0.7,
        fill: 'var(--dsr-kraft-strip)',
        stroke: 'var(--dsr-kraft-stroke)',
        'stroke-opacity': 0.36,
        'stroke-width': 0.65
      })
    )
    g.appendChild(
      mk('line', {
        x1: kx + 1.7,
        y1: topY + 12,
        x2: kx + 6.1,
        y2: topY + 12,
        stroke: 'var(--dsr-kraft-ink)',
        'stroke-width': 1.1,
        opacity: 0.36
      })
    )
    kraft.appendChild(g)
  })
}

/** 采集真实可碎内容元素（标题行 / 来源行 / 正文卡含批注区） */
function resolveRealContentTargets(): HTMLElement[] {
  if (props.contentTargets && props.contentTargets.length > 0) {
    return Array.from(props.contentTargets).filter(el => el.isConnected)
  }
  const reading = document.querySelector<HTMLElement>('.detail-reading')
  if (!reading) return []
  const els = [
    reading.querySelector<HTMLElement>('.detail-header-title-row'),
    reading.querySelector<HTMLElement>('.detail-header-meta'),
    reading.querySelector<HTMLElement>('.detail-article')
  ].filter((el): el is HTMLElement => Boolean(el && el.isConnected))
  return els
}

/** 测量底部碎纸机水平锚位与顶栏下沿，保证碎纸机对准阅读栏底沿且不遮挡顶栏 */
function measureDockAndBoundaries(): {
  topBoundaryY: number
  viewportH: number
} {
  const viewportH = window.innerHeight || 672
  const readingEl = document.querySelector<HTMLElement>('.detail-reading')
  const chromeEl = document.querySelector<HTMLElement>('.detail-chrome-header')
  const readingRect = readingEl?.getBoundingClientRect()
  const chromeRect = chromeEl?.getBoundingClientRect()

  const topBoundaryY =
    chromeRect && chromeRect.bottom > 0 ? Math.max(0, Math.round(chromeRect.bottom + 4)) : 0

  if (readingRect && readingRect.width > 0) {
    const padX = Math.min(12, Math.round(readingRect.width * 0.02))
    const leftPx = Math.max(8, Math.round(readingRect.left - padX))
    const widthPx = Math.min(
      window.innerWidth ? window.innerWidth - 16 : readingRect.width + padX * 2,
      Math.round(readingRect.width + padX * 2)
    )
    dockBoundsStyle.value = {
      left: `${leftPx}px`,
      width: `${widthPx}px`
    }
    skipBoundsStyle.value = {
      top: `${Math.max(12, topBoundaryY - 36)}px`,
      right: `${Math.max(16, Math.round((window.innerWidth || widthPx) - (leftPx + widthPx)) + 4)}px`
    }
  } else {
    dockBoundsStyle.value = {
      left: '12px',
      right: '12px'
    }
    skipBoundsStyle.value = {
      top: '12px',
      right: '16px'
    }
  }

  return { topBoundaryY, viewportH }
}

/** 对真实内容元素施加统一匀速位移 dy（零缩放、零横偏）并在进纸口前唇与顶栏下沿精确 clip-path */
function applyRealContentShift(
  targets: readonly MeasuredTarget[],
  dy: number,
  topBoundaryY: number,
  slotViewportY: number
): void {
  for (const t of targets) {
    const shiftedTop = t.top + dy
    const shiftedBottom = t.bottom + dy
    const cutTop = Math.max(0, Math.round(topBoundaryY - shiftedTop))
    const cutBottom = Math.max(0, Math.round(shiftedBottom - slotViewportY))
    t.el.style.transform = `translate3d(0px, ${dy.toFixed(1)}px, 0)`
    t.el.style.clipPath =
      cutTop > 0 || cutBottom > 0 ? `inset(${cutTop}px 0px ${cutBottom}px 0px)` : ''
  }
}

async function waitAnim(a: Animation, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return
  await new Promise<void>(resolve => {
    const done = () => resolve()
    a.onfinish = done
    a.oncancel = done
    signal.addEventListener(
      'abort',
      () => {
        try {
          a.cancel()
        } catch {
          // ignore
        }
        resolve()
      },
      { once: true }
    )
  })
}

function waitMs(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted || ms <= 0) return Promise.resolve()
  return new Promise(resolve => {
    const id = trackTimer(resolve, ms)
    signal.addEventListener(
      'abort',
      () => {
        window.clearTimeout(id)
        resolve()
      },
      { once: true }
    )
  })
}

function waitUntilOutcome(signal: AbortSignal): Promise<'success' | 'failure'> {
  if (props.apiOutcome === 'success' || props.apiOutcome === 'failure') {
    return Promise.resolve(props.apiOutcome)
  }
  return new Promise(resolve => {
    const stop = watch(
      () => props.apiOutcome,
      v => {
        if (v === 'success' || v === 'failure') {
          stop()
          resolve(v)
        }
      }
    )
    signal.addEventListener(
      'abort',
      () => {
        stop()
        resolve('failure')
      },
      { once: true }
    )
  })
}

function finishOnce(outcome: 'done' | 'restored'): void {
  if (ritualFinished) return
  ritualFinished = true
  // 成功切空态时不先撤销已裁切态，避免切视图前闪回 1 帧旧内容
  clearRuntime(outcome === 'done')
  if (outcome === 'restored') emit('restored')
  else emit('done')
}

function easeOutCubic(t: number): number {
  const inv = 1 - Math.max(0, Math.min(1, t))
  return 1 - inv * inv * inv
}

async function runRitual(): Promise<void> {
  clearRuntime()
  ritualFinished = false
  abort = new AbortController()
  const signal = abort.signal
  showSkip.value = true

  if (!interfaceAnimationEnabled()) {
    const outcome = await waitUntilOutcome(signal)
    if (signal.aborted) return
    finishOnce(outcome === 'failure' ? 'restored' : 'done')
    return
  }

  const { topBoundaryY, viewportH } = measureDockAndBoundaries()
  await nextTick()
  ensureStaticPileSvg()

  const backDock = backDockRef.value
  const dock = dockRef.value
  const chassis = chassisRef.value
  const slotShadow = slotShadowRef.value
  const chamber = chamberRef.value
  const pileLayer = pileLayerRef.value
  const kraftAccents = pileKraftAccentsRef.value

  if (!backDock || !dock || !chassis || !chamber || !pileLayer) {
    finishOnce('done')
    return
  }

  // 测量真实内容元素：零偏移零缩放原地锁定
  const realEls = resolveRealContentTargets()
  measuredTargets = realEls.map(el => {
    const r = el.getBoundingClientRect()
    return {
      el,
      top: r.top,
      bottom: r.bottom,
      height: Math.max(1, r.height || el.offsetHeight || 1),
      prevTransform: el.style.transform,
      prevClipPath: el.style.clipPath,
      prevWillChange: el.style.willChange,
      prevPosition: el.style.position,
      prevZIndex: el.style.zIndex
    }
  })

  // 将真实内容置于后唇(sticky+8)与前脸(sticky+12)之间，零偏移、零缩放
  for (const t of measuredTargets) {
    t.el.style.willChange = 'transform, clip-path'
    t.el.style.position = 'relative'
    t.el.style.zIndex = 'calc(var(--z-sticky) + 10)'
  }

  const slotFromBottom = Math.min(
    DOCK_SLOT_FROM_BOTTOM_PX,
    Math.max(120, Math.round(viewportH * 0.34))
  )
  const slotViewportY = viewportH - slotFromBottom

  const hasMeasuredRects = measuredTargets.some(t => t.height > 1 && t.bottom > t.top)
  const groupTop = hasMeasuredRects
    ? Math.min(...measuredTargets.map(t => t.top))
    : Math.max(topBoundaryY, 96)
  const groupBottom = hasMeasuredRects
    ? Math.max(...measuredTargets.map(t => t.bottom))
    : groupTop + 380
  const groupHeight = Math.max(1, groupBottom - groupTop)

  const isLongContent =
    groupHeight > viewportH * 1.15 || props.sheet.bodyTexts.join('').length > 900

  // 零偏移：内容起点恒为 dy=0，终点使最上方的标题也完全越过进纸口前唇
  const endDy = Math.max(120, Math.round(slotViewportY - groupTop + 6))
  // 若纸底原本在进纸口上方，先匀速下移 gapToSlot 后才开始接触机口吐纸条
  const gapToSlot = Math.max(0, Math.round(slotViewportY - groupBottom))
  const shredTravelPx = Math.max(60, endDy - gapToSlot)

  // 长内容喂速自适应，保证总时长（弹起 + 喂纸 + 沉降 + 退场）严格 ≤ 1800ms
  const popInMs = isLongContent ? 190 : 210
  const settleMs = isLongContent ? 240 : 265
  const exitMs = isLongContent ? 185 : 200
  const maxFeedBudgetMs = DETAIL_LONG_TOTAL_CAP_MS - popInMs - settleMs - exitMs - 85 // 留 85ms 调度余量
  const feedMs = isLongContent
    ? Math.min(maxFeedBudgetMs, Math.max(720, Math.round(endDy * 0.72)))
    : Math.min(maxFeedBudgetMs, Math.round(620 + Math.min(180, Math.max(0, (endDy - 360) * 0.4))))

  const maxPileHeightPx = isLongContent ? 98 : props.hasNotes ? 74 : 64

  pileLayer.style.transform = `translate3d(0, ${PILE_FULL_HEIGHT_PX}px, 0)`
  if (kraftAccents) kraftAccents.setAttribute('opacity', props.hasNotes ? '0.92' : '0')
  slotShadow?.classList.remove('dsr-detail-slot-shadow--active')
  setLed('idle')

  // ── 阶段 1：碎纸机从页面下方弹出停在底部（整页内容此时 0px 偏移、0 缩放、纹丝不动）──
  const popKf: Keyframe[] = [
    { opacity: 0.2, transform: 'translate3d(0, 198px, 0)' },
    { opacity: 1, transform: 'translate3d(0, 0px, 0)' }
  ]
  const popBack = trackAnim(backDock, popKf, {
    duration: popInMs,
    easing: DELETE_SHREDDER_EASE_EMP
  })
  const popFront = trackAnim(dock, popKf, {
    duration: popInMs,
    easing: DELETE_SHREDDER_EASE_EMP
  })
  await Promise.all([waitAnim(popBack, signal), waitAnim(popFront, signal)])
  if (signal.aborted) return

  // 停稳后对已伸到机口下方的内容激活精确裁切（dy=0，可视区域零偏移）
  applyRealContentShift(measuredTargets, 0, topBoundaryY, slotViewportY)

  // ── 阶段 2：内容像页面滚动一样匀速向下移动喂入机器，逐行被碎，标题最后喂完 ──
  const bands = buildDetailSheetTextBands(props.sheet)
  const chamberW = chamber.clientWidth || 430
  const chamberH = chamber.clientHeight || 114
  const { count: colCount, stripW, visualW } = computeDetailChamberStripGeometry(chamberW)

  const feedStart = performance.now()
  const waveIntervalMs = isLongContent ? 68 : 90
  const stopSpawnProgress = 0.88
  let nextWaveAt = 0
  let waveIdx = 0
  let currentDy = 0
  let failedMidFeed = false
  let feedingActivated = false

  await new Promise<void>(resolve => {
    const step = (now: number) => {
      if (signal.aborted) {
        resolve()
        return
      }
      const elapsed = now - feedStart
      const linearProgress = Math.min(1, elapsed / feedMs)
      currentDy = endDy * linearProgress

      // API 失败：在确认可见移动后立刻停喂（至少 ~140ms 或实时触发）
      if (props.apiOutcome === 'failure' && elapsed >= Math.min(160, feedMs * 0.22)) {
        failedMidFeed = true
        resolve()
        return
      }

      // 真实内容匀速向下移动并逐行在进纸口前唇处裁切消失（零缩放、零横移）
      applyRealContentShift(measuredTargets, currentDy, topBoundaryY, slotViewportY)

      // 纸底接触进纸口后开始亮灯、显现接触阴影、4 相位全宽切丝、堆高随喂入比例增长
      if (currentDy >= gapToSlot) {
        if (!feedingActivated) {
          feedingActivated = true
          setLed('active')
          slotShadow?.classList.add('dsr-detail-slot-shadow--active')
        }
        const shredProgress = Math.min(1, (currentDy - gapToSlot) / shredTravelPx)
        const currentPileH = Math.round(
          maxPileHeightPx * Math.max(0, Math.min(1, shredProgress * 1.04))
        )
        pileLayer.style.transform = `translate3d(0, ${PILE_FULL_HEIGHT_PX - currentPileH}px, 0)`

        if (elapsed >= nextWaveAt && shredProgress < stopSpawnProgress) {
          const phaseSlot = waveIdx % 4
          const band = pickBandAtProgress(bands, shredProgress)
          const pileTopY = Math.max(18, chamberH - currentPileH)
          const fallDur = Math.round(230 + (pileTopY / chamberH) * 80)

          for (let col = phaseSlot; col < colCount; col += 4) {
            spawnDetailPaperStrip({
              chamberEl: chamber,
              colIndex: col,
              stripW,
              visualW,
              chamberW,
              chamberH,
              band,
              pileTopY,
              waveSeed: waveIdx + 1,
              fallDurationMs: fallDur,
              signal
            })
          }

          waveIdx += 1
          nextWaveAt = elapsed + waveIntervalMs
        }
      }

      if (linearProgress < 1) {
        activeRaf = window.requestAnimationFrame(step)
      } else {
        resolve()
      }
    }
    activeRaf = window.requestAnimationFrame(step)
  })

  if (activeRaf) {
    window.cancelAnimationFrame(activeRaf)
    activeRaf = 0
  }
  if (signal.aborted) return

  const finalOutcome = failedMidFeed
    ? 'failure'
    : props.apiOutcome === 'pending'
      ? await waitUntilOutcome(signal)
      : props.apiOutcome

  if (signal.aborted) return

  // ── 分支 A：API 失败 → 停喂微震 → 真实内容平滑滚回原位(dy→0)恢复 → 机器沉下 → restored ──
  if (finalOutcome === 'failure') {
    setLed('error')
    const jamAnim = trackAnim(
      chassis,
      [
        { transform: 'translate3d(0, 0, 0)' },
        { transform: 'translate3d(-2px, 0, 0)', offset: 0.28 },
        { transform: 'translate3d(2px, 0, 0)', offset: 0.62 },
        { transform: 'translate3d(0, 0, 0)' }
      ],
      { duration: 115, easing: DELETE_SHREDDER_EASE_STD }
    )
    await waitAnim(jamAnim, signal)
    if (signal.aborted) return

    slotShadow?.classList.remove('dsr-detail-slot-shadow--active')
    const restoreMs = 300
    const dockExitMs = 220

    // 堆层清空 + 碎纸机错峰下沉
    trackAnim(
      pileLayer,
      [
        { transform: pileLayer.style.transform || `translate3d(0, ${PILE_FULL_HEIGHT_PX}px, 0)` },
        { transform: `translate3d(0, ${PILE_FULL_HEIGHT_PX}px, 0)` }
      ],
      { duration: 140, easing: DELETE_SHREDDER_EASE_STD }
    )
    const failExitKf: Keyframe[] = [
      { opacity: 1, transform: 'translate3d(0, 0px, 0)' },
      { opacity: 0.1, transform: 'translate3d(0, 198px, 0)' }
    ]
    const exitBack = trackAnim(backDock, failExitKf, {
      delay: 55,
      duration: dockExitMs,
      easing: DELETE_SHREDDER_EASE_STD
    })
    const exitFront = trackAnim(dock, failExitKf, {
      delay: 55,
      duration: dockExitMs,
      easing: DELETE_SHREDDER_EASE_STD
    })

    // 真实内容从 currentDy 平滑滚回 0 原位并同步展开 clip-path
    const startRollbackDy = currentDy
    const rollbackStart = performance.now()
    const rollbackPromise = new Promise<void>(resolve => {
      const stepBack = (now: number) => {
        if (signal.aborted) {
          resolve()
          return
        }
        const t = Math.min(1, (now - rollbackStart) / restoreMs)
        const dy = startRollbackDy * (1 - easeOutCubic(t))
        applyRealContentShift(measuredTargets, dy, topBoundaryY, slotViewportY)
        if (t < 1) {
          activeRaf = window.requestAnimationFrame(stepBack)
        } else {
          resolve()
        }
      }
      activeRaf = window.requestAnimationFrame(stepBack)
    })

    await Promise.all([rollbackPromise, waitAnim(exitBack, signal), waitAnim(exitFront, signal)])
    if (!signal.aborted) finishOnce('restored')
    return
  }

  // ── 分支 B：标题喂完 → 尾批纸条落定沉降 → 机器沉下 → 删除完成态 ──
  setLed('settle')
  slotShadow?.classList.remove('dsr-detail-slot-shadow--active')
  applyRealContentShift(measuredTargets, endDy, topBoundaryY, slotViewportY)

  const settledY = PILE_FULL_HEIGHT_PX - maxPileHeightPx
  trackAnim(
    pileLayer,
    [
      { transform: `translate3d(0, ${settledY}px, 0)` },
      { transform: `translate3d(0, ${settledY + 5}px, 0)` }
    ],
    { delay: 85, duration: Math.max(110, settleMs - 85), easing: DELETE_SHREDDER_EASE_STD }
  )
  await waitMs(settleMs, signal)
  if (signal.aborted) return

  const exitKf: Keyframe[] = [
    { opacity: 1, transform: 'translate3d(0, 0px, 0)' },
    { opacity: 0, transform: 'translate3d(0, 198px, 0)' }
  ]
  const exitBackOk = trackAnim(backDock, exitKf, {
    duration: exitMs,
    easing: DELETE_SHREDDER_EASE_STD
  })
  const exitFrontOk = trackAnim(dock, exitKf, {
    duration: exitMs,
    easing: DELETE_SHREDDER_EASE_STD
  })
  await Promise.all([waitAnim(exitBackOk, signal), waitAnim(exitFrontOk, signal)])
  if (!signal.aborted) finishOnce('done')
}

function handleSkip(): void {
  emit('skip')
  if (props.apiOutcome === 'failure') {
    finishOnce('restored')
  } else if (props.apiOutcome === 'success') {
    finishOnce('done')
  } else {
    const pendingAbort = new AbortController()
    clearRuntime()
    abort = pendingAbort
    void waitUntilOutcome(pendingAbort.signal).then(outcome => {
      if (pendingAbort.signal.aborted) return
      finishOnce(outcome === 'failure' ? 'restored' : 'done')
    })
  }
}

function handleKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape' && props.active) {
    event.preventDefault()
    handleSkip()
  }
}

watch(
  () => props.active,
  async active => {
    if (!active) {
      window.removeEventListener('keydown', handleKeydown)
      clearRuntime()
      return
    }
    window.addEventListener('keydown', handleKeydown)
    capTimer = window.setTimeout(() => {
      if (ritualFinished) return
      if (props.apiOutcome === 'failure') {
        finishOnce('restored')
      } else if (props.apiOutcome === 'success') {
        finishOnce('done')
      }
    }, DETAIL_LONG_TOTAL_CAP_MS)
    await runRitual()
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown)
  clearRuntime()
})

defineExpose({
  focusSkip(): void {
    skipRef.value?.focus()
  }
})
</script>

<template>
  <template v-if="active">
    <!-- 透明点击跳过遮罩（不遮挡视觉、点击页面任意空白可跳过，位于真实内容下/外） -->
    <div
      class="dsr-detail-scrim"
      data-testid="detail-shredder-ritual"
      aria-hidden="true"
      @click="handleSkip"
    />

    <!-- 后唇背板（z=sticky+8，位于真实内容纸后方，形成真实进纸口插缝透视） -->
    <div
      ref="backDockRef"
      class="dsr-detail-back-dock"
      data-testid="detail-shredder-back-dock"
      :style="dockBoundsStyle"
      aria-hidden="true"
    >
      <div class="dsr-detail-back-lip">
        <div class="dsr-detail-slot-recess" />
      </div>
    </div>

    <!-- 机头前脸与透明仓（z=sticky+12，固定贴在视口底沿，压住真实内容进纸裁切线） -->
    <div
      ref="dockRef"
      class="dsr-detail-dock"
      data-testid="detail-shredder-dock"
      :style="dockBoundsStyle"
      aria-hidden="true"
      @click="handleSkip"
    >
      <div ref="chassisRef" class="dsr-detail-chassis">
        <div class="dsr-detail-head">
          <div ref="slotShadowRef" class="dsr-detail-slot-shadow" />
          <div class="dsr-detail-slot" />
          <div class="dsr-detail-head__panel">
            <span>YIVENO · S-04</span>
            <span class="dsr-detail-head__status">
              <span ref="statusLabelRef">READY</span>
              <span ref="ledRef" class="dsr-detail-led" />
            </span>
          </div>
        </div>
        <div class="dsr-detail-bin">
          <div ref="chamberRef" class="dsr-detail-chamber" data-testid="detail-shredder-chamber" />
          <div ref="pileLayerRef" class="dsr-detail-pile-layer" data-testid="detail-shredder-pile">
            <svg class="dsr-detail-pile-svg" viewBox="0 0 460 118" preserveAspectRatio="none">
              <defs>
                <linearGradient id="dsr-detail-pile-shade" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stop-color="var(--dsr-pile-depth-mid)" stop-opacity="0" />
                  <stop offset="52%" stop-color="var(--dsr-pile-depth-mid)" stop-opacity="1" />
                  <stop offset="100%" stop-color="var(--dsr-pile-depth-bot)" stop-opacity="1" />
                </linearGradient>
              </defs>
              <path
                d="M0 32 Q42 18 86 26 T178 22 T272 20 T368 25 T460 30 L460 118 L0 118 Z"
                fill="var(--dsr-strip-bg-alt)"
              />
              <g ref="pileClusterBackRef" />
              <g ref="pileClusterFrontRef" />
              <g ref="pileKraftAccentsRef" opacity="0" />
              <rect x="0" y="14" width="460" height="104" fill="url(#dsr-detail-pile-shade)" />
            </svg>
          </div>
          <div class="dsr-detail-glass" />
        </div>
      </div>
    </div>

    <button
      v-if="showSkip"
      ref="skipRef"
      type="button"
      class="dsr-detail-skip"
      data-testid="detail-shredder-skip"
      :style="skipBoundsStyle"
      :title="skipLabel"
      :aria-label="skipLabel"
      @click.stop="handleSkip"
    >
      {{ skipLabel }}
    </button>
  </template>
</template>

<style scoped>
/* 透明交互层：点击页面任意处可跳过，本身零遮挡，真实整页内容完全原样呈现 */
.dsr-detail-scrim {
  position: fixed;
  inset: 0;
  z-index: calc(var(--z-sticky) + 11);
  background: transparent;
  cursor: pointer;
}

/* 后唇背板：z=sticky+8，位于真实详情页内容（sticky+10）后方 */
.dsr-detail-back-dock {
  position: fixed;
  bottom: var(--space-dsr-back-dock-bottom);
  height: var(--space-dsr-back-dock-h);
  z-index: calc(var(--z-sticky) + 8);
  pointer-events: none;
  transform: translate3d(0, 204px, 0);
  opacity: 0;
  will-change: transform, opacity;
}

.dsr-detail-back-lip {
  position: relative;
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  border-radius: var(--radius-lg) var(--radius-lg) 0 0;
  background: linear-gradient(
    to bottom,
    var(--dsr-shred-head-top) 0%,
    var(--dsr-shred-head-mid) 58%,
    var(--dsr-shred-slot-deep) 100%
  );
  border: 1px solid var(--dsr-shred-head-stroke);
  border-bottom: 0;
  box-shadow: inset 0 1px 0 var(--dsr-shred-head-rim);
  padding: var(--space-dsr-print-y-lo) var(--space-dsr-print-x-rail) 0;
}

.dsr-detail-slot-recess {
  width: 100%;
  height: var(--space-dsr-print-x-rail);
  border-radius: var(--radius-xs) var(--radius-xs) 0 0;
  background: var(--dsr-shred-slot-deep);
}

/* 机头前脸与透明仓：z=sticky+12，固定在视口底沿，压住真实内容进纸裁切线 */
.dsr-detail-dock {
  position: fixed;
  bottom: 0;
  height: var(--space-dsr-dock-h);
  z-index: calc(var(--z-sticky) + 12);
  pointer-events: auto;
  cursor: pointer;
  transform: translate3d(0, 204px, 0);
  opacity: 0;
  will-change: transform, opacity;
}

.dsr-detail-chassis {
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  will-change: transform;
}

.dsr-detail-head {
  position: relative;
  z-index: calc(var(--z-base) + 6);
  flex: none;
  height: var(--space-dsr-head-h);
  box-sizing: border-box;
  border-radius: var(--radius-xs) var(--radius-xs) 0 0;
  background: linear-gradient(
    to bottom,
    var(--dsr-shred-head-mid) 0%,
    var(--dsr-shred-head-bot) 100%
  );
  border: 1px solid var(--dsr-shred-head-stroke);
  border-top: 1px solid var(--dsr-shred-slot-lip);
  box-shadow: inset 0 1px 0 color-mix(in srgb, var(--dsr-shred-head-rim) 72%, transparent);
  display: flex;
  align-items: center;
  padding: 0 var(--space-md);
}

/* 进纸口接触阴影：紧贴真实内容插入机口前唇上方的 10px 柔暗咬合影 */
.dsr-detail-slot-shadow {
  position: absolute;
  left: var(--space-md);
  right: var(--space-md);
  top: calc(-1 * var(--space-dsr-slot-shadow-h) - 1px);
  height: var(--space-dsr-slot-shadow-h);
  pointer-events: none;
  background: linear-gradient(
    to bottom,
    transparent 0%,
    var(--dsr-slot-shadow-mid) 62%,
    var(--dsr-slot-shadow-edge) 100%
  );
  opacity: 0;
  transition: opacity var(--motion-duration-fast) var(--motion-easing-standard);
}

.dsr-detail-slot-shadow--active {
  opacity: 1;
}

.dsr-detail-slot {
  position: absolute;
  left: var(--space-dsr-print-x-rail);
  right: var(--space-dsr-print-x-rail);
  top: -2px;
  height: 3px;
  border-radius: var(--radius-xs);
  background: linear-gradient(
    to right,
    transparent 0%,
    var(--dsr-shred-slot-lip) 8%,
    color-mix(in srgb, var(--dsr-shred-head-rim) 85%, transparent) 50%,
    var(--dsr-shred-slot-lip) 92%,
    transparent 100%
  );
  opacity: 0.72;
}

.dsr-detail-head__panel {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-family: var(--font-mono);
  font-size: var(--text-dsr-micro);
  letter-spacing: 0.08em;
  color: var(--dsr-shred-panel-ink);
  user-select: none;
}

.dsr-detail-head__status {
  display: inline-flex;
  align-items: center;
  gap: var(--space-dsr-gap-pill);
}

.dsr-detail-led {
  width: var(--space-dsr-led);
  height: var(--space-dsr-led);
  border-radius: var(--radius-full);
  background: var(--dsr-shred-led-idle);
}

.dsr-detail-led--active {
  background: var(--dsr-shred-led-active);
}

.dsr-detail-led--error {
  background: var(--dsr-shred-led-error);
}

.dsr-detail-bin {
  position: relative;
  flex: 1 1 auto;
  margin: 0 var(--space-dsr-gap-tight);
  border-left: 5px solid var(--dsr-shred-bin-frame);
  border-right: 5px solid var(--dsr-shred-bin-frame);
  border-bottom: 6px solid var(--dsr-shred-bin-frame);
  border-radius: 0 0 var(--radius-sm) var(--radius-sm);
  background: var(--dsr-shred-bin-back);
  overflow: hidden;
}

.dsr-detail-chamber {
  position: absolute;
  inset: 0 var(--space-dsr-bin-pad);
  z-index: calc(var(--z-base) + 2);
  overflow: hidden;
}

.dsr-detail-pile-layer {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: var(--space-dsr-chamber-h);
  z-index: calc(var(--z-base) + 4);
  pointer-events: none;
  transform: translate3d(0, var(--space-dsr-chamber-h), 0);
  will-change: transform;
}

.dsr-detail-pile-svg {
  display: block;
  width: 100%;
  height: 100%;
}

.dsr-detail-glass {
  position: absolute;
  inset: 0;
  z-index: calc(var(--z-base) + 6);
  pointer-events: none;
  background:
    linear-gradient(
      115deg,
      transparent 0%,
      transparent 16%,
      var(--dsr-shred-bin-glint) 22%,
      transparent 29%,
      transparent 66%,
      var(--dsr-shred-bin-glass) 72%,
      transparent 78%
    ),
    linear-gradient(
      to bottom,
      var(--dsr-shred-bin-vignette) 0%,
      transparent 14%,
      transparent 88%,
      var(--dsr-shred-bin-vignette) 100%
    );
  border: 1px solid color-mix(in srgb, var(--dsr-shred-bin-border) 38%, transparent);
  border-top: 0;
}

.dsr-detail-skip {
  pointer-events: auto;
  position: fixed;
  z-index: calc(var(--z-sticky) + 16);
  border: 1px solid var(--border);
  background: var(--surface-card);
  color: var(--on-surface);
  border-radius: var(--radius-full);
  padding: var(--space-dsr-skip-pad-y) var(--space-dsr-skip-pad-x);
  font: inherit;
  font-size: var(--text-dsr-skip);
  cursor: pointer;
}

.dsr-detail-skip:focus-visible {
  outline: 2px solid var(--focus-ring);
  outline-offset: 2px;
}
</style>
