<script setup lang="ts">
/**
 * 详情页单条删除 · 底部碎纸机仪式（严格对齐 artifacts/detail-shredder-ritual/preview.html 定版参数）。
 * - 固定视口锚定阅读栏（返回箭头下方至视口底沿）：顶栏/返回静止，长内容碎纸机绝不掉出屏底。
 * - 三明治进纸口穿插：后唇背板 z=4 → 内容纸裁切罩 z=8（进纸口前唇精确 clip-path）→ 机头前脸与透明仓 z=12。
 * - 单向向下零回拉 + 55ms 咬合微顿 + 4 相位全宽 7-9px 真实文本细丝帘 + 尾批落堆归零沉降 + 长内容 1.8s 封顶。
 * - API 失败立即停喂、红灯、±2px 机械微震、解除裁切、整纸平滑回升复原、堆层清场退场。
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
  /** API 已成功：演完进空状态；未决时并行等 settle；失败时停喂回升 */
  apiOutcome: 'pending' | 'success' | 'failure'
  sheet: DetailShredSheetInput
  skipLabel: string
  hasNotes: boolean
}>()

const emit = defineEmits<{
  done: []
  restored: []
  skip: []
}>()

const rootRef = useTemplateRef<HTMLElement>('rootRef')
const backDockRef = useTemplateRef<HTMLElement>('backDockRef')
const clipMaskRef = useTemplateRef<HTMLElement>('clipMaskRef')
const paperRef = useTemplateRef<HTMLElement>('paperRef')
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

const showSkip = ref(false)
const stageStyle = ref<Record<string, string>>({})
let abort: AbortController | null = null
let capTimer = 0
let activeTimers: number[] = []
let activeAnims: Animation[] = []
let activeRaf = 0
let pileSvgBuilt = false
let ritualFinished = false

const DOCK_SLOT_FROM_BOTTOM_PX = 167
const PILE_FULL_HEIGHT_PX = 118
const BITE_MS = 55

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

function clearRuntime(): void {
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

/** 一次性构建透明仓静态细丝簇 SVG（两层微倾 7.8px 细丝 + 批注牛皮纸暖色丝簇，零运行时活 DOM 累加） */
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

/** 测量视口内阅读区边界：顶栏与返回箭头永远露在上方纹丝不动，碎纸机永远贴合浏览器视口底沿 */
function measureFixedStageBounds(): void {
  const readingEl = document.querySelector<HTMLElement>('.detail-reading')
  const backEl = document.querySelector<HTMLElement>('.detail-back')
  const readingRect = readingEl?.getBoundingClientRect()
  const backRect = backEl?.getBoundingClientRect()
  if (readingRect && readingRect.width > 0) {
    const topPx = backRect && backRect.bottom > 0 ? Math.max(0, Math.round(backRect.bottom + 4)) : 0
    stageStyle.value = {
      top: `${topPx}px`,
      left: `${Math.round(readingRect.left)}px`,
      width: `${Math.round(readingRect.width)}px`,
      bottom: '0px'
    }
    return
  }
  stageStyle.value = {
    top: '0px',
    left: '0px',
    right: '0px',
    bottom: '0px'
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
  clearRuntime()
  if (outcome === 'restored') emit('restored')
  else emit('done')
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

  measureFixedStageBounds()
  await nextTick()
  ensureStaticPileSvg()

  const root = rootRef.value
  const backDock = backDockRef.value
  const clipMask = clipMaskRef.value
  const paper = paperRef.value
  const dock = dockRef.value
  const chassis = chassisRef.value
  const slotShadow = slotShadowRef.value
  const chamber = chamberRef.value
  const pileLayer = pileLayerRef.value
  const kraftAccents = pileKraftAccentsRef.value

  if (!root || !backDock || !clipMask || !paper || !dock || !chassis || !chamber || !pileLayer) {
    finishOnce('done')
    return
  }

  const stageH = root.clientHeight || window.innerHeight || 576
  const slotFromBottom = Math.min(
    DOCK_SLOT_FROM_BOTTOM_PX,
    Math.max(120, Math.round(stageH * 0.34))
  )
  const slotLineY = stageH - slotFromBottom
  const sheetH = paper.offsetHeight || 380
  const sheetTopOffset = paper.offsetTop || 0
  const isLongContent = sheetH > stageH * 1.35 || props.sheet.bodyTexts.join('').length > 900

  // 单向向下零回拉：短纸底边若高于机口则轻向下放入暗缝 6px；长纸从 0 原位直接咬合加速向下
  const baseStartY = 0
  const currentBottomY = sheetTopOffset + baseStartY + sheetH
  const dropToSlotPx = Math.max(0, Math.round(slotLineY - currentBottomY + 6))
  const engagedY = baseStartY + dropToSlotPx
  const bitePx = 8
  const postBiteY = engagedY + bitePx
  const endY = slotLineY - sheetTopOffset + 6
  const remainingTravelPx = Math.max(80, endY - postBiteY)

  const hiddenBelowSlotPx = Math.max(0, currentBottomY - slotLineY)
  const preFeedRatio = isLongContent
    ? Math.min(0.28, (hiddenBelowSlotPx / Math.max(1, sheetH)) * 0.36)
    : 0

  // 对齐 preview.html 定版节奏预算（长内容严格 ≤ 1800ms）
  const popInMs = isLongContent ? 195 : 215
  const feedMs = isLongContent
    ? Math.min(820, Math.round(680 + (remainingTravelPx / 1200) * 140))
    : Math.round(580 + Math.min(120, Math.max(0, (sheetH - 340) * 0.38)))
  const settleMs = isLongContent ? 255 : 275
  const exitMs = isLongContent ? 185 : 205

  const maxPileHeightPx = isLongContent ? 98 : props.hasNotes ? 74 : 64
  const startPileH = Math.round(maxPileHeightPx * preFeedRatio)

  // 初始化各层状态
  pileLayer.style.transform = `translate3d(0, ${PILE_FULL_HEIGHT_PX - startPileH}px, 0)`
  if (kraftAccents) kraftAccents.setAttribute('opacity', props.hasNotes ? '0.92' : '0')
  paper.style.transform = `translate3d(0, ${baseStartY}px, 0)`
  clipMask.style.clipPath = `inset(0px 0px ${slotFromBottom}px 0px)`
  slotShadow?.classList.remove('dsr-detail-slot-shadow--active')
  setLed('idle')

  // ── 阶段 1：三明治碎纸机（后唇背板 + 前脸透明仓）从视口底部弹起停稳；短纸轻向下入缝 ──
  const popKf: Keyframe[] = [
    { opacity: 0.2, transform: 'translate3d(0, 198px, 0)' },
    { opacity: 1, transform: 'translate3d(0, 0px, 0)' }
  ]
  const popBack = trackAnim(backDock, popKf, {
    duration: popInMs,
    easing: DELETE_SHREDDER_EASE_EMP
  })
  const popFront = trackAnim(dock, popKf, { duration: popInMs, easing: DELETE_SHREDDER_EASE_EMP })
  if (dropToSlotPx > 0) {
    trackAnim(
      paper,
      [
        { transform: `translate3d(0, ${baseStartY}px, 0)` },
        { transform: `translate3d(0, ${engagedY}px, 0)` }
      ],
      { duration: popInMs, easing: DELETE_SHREDDER_EASE_EMP }
    )
  }
  trackTimer(
    () => {
      if (!signal.aborted) slotShadow?.classList.add('dsr-detail-slot-shadow--active')
    },
    Math.round(popInMs * 0.62)
  )

  await Promise.all([waitAnim(popBack, signal), waitAnim(popFront, signal)])
  if (signal.aborted) return

  // ── 阶段 2：55ms 滚刀咬合微顿 ──
  setLed('active')
  const biteAnim = trackAnim(
    paper,
    [
      { transform: `translate3d(0, ${engagedY}px, 0)` },
      { transform: `translate3d(0, ${postBiteY}px, 0)` }
    ],
    { duration: BITE_MS, easing: 'cubic-bezier(0.32, 0, 0.2, 1)' }
  )
  await waitAnim(biteAnim, signal)
  if (signal.aborted) return

  // ── 阶段 3：单向匀速喂纸 + 4 相位全宽 7-9px 细丝帘慢飘堆积 ──
  const bands = buildDetailSheetTextBands(props.sheet)
  const chamberW = chamber.clientWidth || 430
  const chamberH = chamber.clientHeight || 114
  const { count: colCount, stripW, visualW } = computeDetailChamberStripGeometry(chamberW)

  const feedAnim = trackAnim(
    paper,
    [
      { transform: `translate3d(0, ${postBiteY}px, 0)` },
      { transform: `translate3d(0, ${endY}px, 0)` }
    ],
    { duration: feedMs, easing: 'linear' }
  )

  const feedStart = performance.now()
  const waveIntervalMs = isLongContent ? 70 : 92
  const stopSpawnProgress = 0.86
  let nextWaveAt = 0
  let waveIdx = 0
  let lastProgress = 0
  let failedMidFeed = false

  await new Promise<void>(resolve => {
    const step = (now: number) => {
      if (signal.aborted) {
        resolve()
        return
      }
      const elapsed = now - feedStart
      const rawProgress = Math.min(1, elapsed / feedMs)
      lastProgress = rawProgress

      // API 失败：至少咬合试拉 ~140ms 后立即停喂（若本来就 >140ms 则当下急停）
      if (props.apiOutcome === 'failure' && elapsed >= Math.min(160, feedMs * 0.24)) {
        failedMidFeed = true
        resolve()
        return
      }

      const effectiveFeedRatio = preFeedRatio + rawProgress * (1 - preFeedRatio)
      const currentPileH = Math.round(
        startPileH + (maxPileHeightPx - startPileH) * Math.max(0, Math.min(1, rawProgress * 1.03))
      )
      pileLayer.style.transform = `translate3d(0, ${PILE_FULL_HEIGHT_PX - currentPileH}px, 0)`

      if (elapsed >= nextWaveAt && rawProgress < stopSpawnProgress) {
        const phaseSlot = waveIdx % 4
        const band = pickBandAtProgress(bands, effectiveFeedRatio)
        const pileTopY = Math.max(18, chamberH - currentPileH)
        const fallDur = Math.round(235 + (pileTopY / chamberH) * 85)

        // 全宽 4 相位交错细丝帘（每波覆盖 1/4 全宽列，4 波铺满整宽）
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

      if (rawProgress < 1) {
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

  // ── 分支 A：API 失败 → 红灯卡停微震 → 整纸平滑上移复原 → 堆层清空 → 碎纸机下沉退场 ──
  if (finalOutcome === 'failure') {
    const currentY = Math.round(postBiteY + remainingTravelPx * lastProgress)
    try {
      feedAnim.cancel()
    } catch {
      // ignore
    }
    paper.style.transform = `translate3d(0, ${currentY}px, 0)`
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

    const restoreMask = trackAnim(
      clipMask,
      [
        { clipPath: `inset(0px 0px ${slotFromBottom}px 0px)` },
        { clipPath: 'inset(0px 0px 0px 0px)' }
      ],
      { duration: restoreMs, easing: DELETE_SHREDDER_EASE_EMP }
    )
    const restorePaper = trackAnim(
      paper,
      [{ transform: `translate3d(0, ${currentY}px, 0)` }, { transform: 'translate3d(0, 0px, 0)' }],
      { duration: restoreMs, easing: DELETE_SHREDDER_EASE_EMP }
    )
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
    await Promise.all([
      waitAnim(restoreMask, signal),
      waitAnim(restorePaper, signal),
      waitAnim(exitBack, signal),
      waitAnim(exitFront, signal)
    ])
    if (!signal.aborted) finishOnce('restored')
    return
  }

  // ── 分支 B：成功喂完 → 尾批细丝落入堆层归零 → 堆层轻压 5px 沉实 → 碎纸机下沉退场 ──
  setLed('settle')
  paper.style.opacity = '0'
  slotShadow?.classList.remove('dsr-detail-slot-shadow--active')

  const settledY = PILE_FULL_HEIGHT_PX - maxPileHeightPx
  trackAnim(
    pileLayer,
    [
      { transform: `translate3d(0, ${settledY}px, 0)` },
      { transform: `translate3d(0, ${settledY + 5}px, 0)` }
    ],
    { delay: 90, duration: Math.max(120, settleMs - 90), easing: DELETE_SHREDDER_EASE_STD }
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
    // pending：先立刻停止过程动画并等待 API 终态
    const pendingAbort = new AbortController()
    clearRuntime()
    abort = pendingAbort
    void waitUntilOutcome(pendingAbort.signal).then(outcome => {
      if (pendingAbort.signal.aborted) return
      finishOnce(outcome === 'failure' ? 'restored' : 'done')
    })
  }
}

function handleStageClick(event: MouseEvent): void {
  const target = event.target as HTMLElement | null
  if (target?.closest('button')) return
  handleSkip()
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
    rootRef.value?.querySelector<HTMLButtonElement>('.dsr-detail-skip')?.focus()
  }
})
</script>

<template>
  <div
    v-if="active"
    ref="rootRef"
    class="dsr-detail-root"
    data-testid="detail-shredder-ritual"
    :style="stageStyle"
    @click="handleStageClick"
  >
    <!-- 后唇背板（z=4，位于纸页后方形成真实插缝透视） -->
    <div
      ref="backDockRef"
      class="dsr-detail-back-dock"
      data-testid="detail-shredder-back-dock"
      aria-hidden="true"
    >
      <div class="dsr-detail-back-lip">
        <div class="dsr-detail-slot-recess" />
      </div>
    </div>

    <!-- 进纸口裁切罩（z=8，进纸口前唇处 clip-path 精确裁切纸页） -->
    <div ref="clipMaskRef" class="dsr-detail-clip-mask" aria-hidden="true">
      <article ref="paperRef" class="dsr-detail-paper" data-testid="detail-shredder-paper">
        <div class="dsr-detail-paper__head">
          <h2 class="dsr-detail-paper__title">{{ sheet.title }}</h2>
          <p v-if="sheet.sourceLabel" class="dsr-detail-paper__meta">{{ sheet.sourceLabel }}</p>
        </div>

        <div class="dsr-detail-paper__body-card">
          <p v-for="(block, idx) in sheet.bodyTexts" :key="idx" class="dsr-detail-paper__body">
            {{ block }}
          </p>
        </div>

        <section v-if="sheet.notes.length > 0" class="dsr-detail-paper__notes">
          <p v-for="(note, idx) in sheet.notes" :key="`n-${idx}`" class="dsr-detail-paper__note">
            <span v-if="note.time" class="dsr-detail-paper__note-time">{{ note.time }}</span>
            <span>{{ note.text }}</span>
          </p>
        </section>
      </article>
    </div>

    <!-- 机头前脸与透明仓（z=12，压住纸页裁切线 + 透明仓落丝 + 细丝簇堆层） -->
    <div
      ref="dockRef"
      class="dsr-detail-dock"
      data-testid="detail-shredder-dock"
      aria-hidden="true"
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
      type="button"
      class="dsr-detail-skip"
      data-testid="detail-shredder-skip"
      :title="skipLabel"
      :aria-label="skipLabel"
      @click.stop="handleSkip"
    >
      {{ skipLabel }}
    </button>
  </div>
</template>

<style scoped>
.dsr-detail-root {
  position: fixed;
  z-index: calc(var(--z-sticky) + 12);
  pointer-events: auto;
  cursor: pointer;
  overflow: hidden;
  background: var(--surface);
}

/* 后唇背板：z=4，位于内容纸后方 */
.dsr-detail-back-dock {
  position: absolute;
  left: var(--space-dsr-dock-x);
  right: var(--space-dsr-dock-x);
  bottom: var(--space-dsr-back-dock-bottom);
  height: var(--space-dsr-back-dock-h);
  z-index: calc(var(--z-base) + 4);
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

/* 进纸口裁切罩：z=8 */
.dsr-detail-clip-mask {
  position: absolute;
  inset: 0;
  z-index: calc(var(--z-base) + 8);
  padding: var(--space-2xs) var(--space-dsr-dock-x) var(--space-lg);
  overflow: hidden;
  pointer-events: none;
  will-change: clip-path;
}

/* 整张 sage 纸页（与导出包裹 / 导入拆箱同族） */
.dsr-detail-paper {
  position: relative;
  width: 100%;
  box-sizing: border-box;
  border: 1px solid var(--border);
  border-radius: var(--radius-lg);
  background: linear-gradient(
    to bottom,
    color-mix(in srgb, var(--dsr-kraft-strip) 38%, var(--dsr-strip-bg)) 0%,
    var(--dsr-strip-bg) 54px,
    var(--dsr-strip-bg) 100%
  );
  padding: var(--space-md) var(--space-indent);
  display: grid;
  gap: var(--space-sm);
  color: var(--on-surface);
  will-change: transform, opacity;
}

.dsr-detail-paper::before {
  content: '';
  position: absolute;
  left: var(--space-indent);
  right: var(--space-indent);
  top: 0;
  height: 3px;
  border-radius: 0 0 var(--radius-xs) var(--radius-xs);
  background: linear-gradient(
    to right,
    var(--accent) 0%,
    color-mix(in srgb, var(--accent) 45%, var(--dsr-kraft-stroke)) 62%,
    color-mix(in srgb, var(--dsr-kraft-stroke) 42%, transparent) 100%
  );
  opacity: 0.72;
}

.dsr-detail-paper__head {
  display: grid;
  gap: var(--space-dsr-gap-pill);
}

.dsr-detail-paper__title {
  margin: 0;
  font-size: var(--text-title);
  font-weight: var(--font-weight-semibold);
  line-height: var(--leading-snug);
  color: var(--on-surface);
  overflow-wrap: anywhere;
}

.dsr-detail-paper__meta {
  margin: 0;
  font-size: var(--text-meta);
  line-height: var(--leading-snug);
  color: var(--on-surface-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.dsr-detail-paper__body-card {
  padding: var(--space-sm) var(--space-md);
  border-radius: var(--radius);
  border: 1px solid var(--border);
  background: var(--surface-card);
  display: grid;
  gap: var(--space-xs);
}

.dsr-detail-paper__body {
  margin: 0;
  font-size: var(--text-body);
  line-height: var(--leading-relaxed);
  color: var(--on-surface);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.dsr-detail-paper__notes {
  padding: var(--space-sm) var(--space-md);
  border-radius: var(--radius);
  border: 1px solid color-mix(in srgb, var(--dsr-kraft-stroke) 36%, var(--border));
  background: var(--dsr-kraft-strip);
  display: grid;
  gap: var(--space-xs);
}

.dsr-detail-paper__note {
  margin: 0;
  display: grid;
  gap: var(--space-2xs);
  font-size: var(--text-meta);
  line-height: var(--leading-relaxed);
  color: var(--dsr-kraft-ink);
}

.dsr-detail-paper__note-time {
  font-size: var(--text-dsr-ink);
  color: var(--on-surface-muted);
}

/* 机头前脸与透明仓：z=12，压住纸页裁切线 */
.dsr-detail-dock {
  position: absolute;
  left: var(--space-dsr-dock-x);
  right: var(--space-dsr-dock-x);
  bottom: 0;
  height: var(--space-dsr-dock-h);
  z-index: calc(var(--z-base) + 12);
  pointer-events: none;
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

/* 进纸口接触阴影：紧贴纸张插入机口前唇上方的 10px 柔暗咬合影 */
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
  position: absolute;
  top: var(--space-xs);
  right: var(--space-sm);
  z-index: calc(var(--z-base) + 16);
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
