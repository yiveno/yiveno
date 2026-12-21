/**
 * DEV-only：Side Panel 回合几何时间线。
 * 在 pending / 理解行 / 卡片首帧·落定 / retain 锁卸 / 三槽挂载与 layout-shift
 * 时刻采样回合与三槽 rect，标出哪段高度变化在推三槽。
 * 生产：仅经 install-cls-probe 动态挂载；本模块不得静态进产品页。
 */

import { logger } from '@/infrastructure/logging/logger'

/** 时间线阶段（与产品挂载门对齐，便于对照探针） */
export type RoundGeometryStage =
  | 'pending_mount'
  | 'understanding_row'
  | 'cards_first_frame'
  | 'cards_settled'
  | 'retain_unlock'
  | 'chrome_mount'
  | 'mutation'
  | 'shift_correlate'

export type RegionRect = {
  present: boolean
  top: number
  height: number
}

export type RoundGeometrySnapshot = {
  t: number
  stage: RoundGeometryStage
  turn: RegionRect
  pending: RegionRect
  leading: RegionRect
  candidates: RegionRect
  showMore: RegionRect
  afterCards: RegionRect
  quickFeedback: RegionRect
  saneLock: boolean
  saneFloor: boolean
  /** 是否挂 chrome-reserve */
  chromeReserve: boolean
  cardCount: number
  /** 各 li 实测高（含占位） */
  cardHeights: number[]
  /**
   * 预留作用：height 优先（四轮定高）；否则 min-height；无则 null。
   * 四轮机制要求 reserveKind=height，禁仅 min-height 可顶开。
   */
  reservePx: number | null
  /** height | min-height | none */
  reserveKind: 'height' | 'min-height' | 'none'
  /** 作用元素：ol | block | none */
  reserveOn: 'ol' | 'block' | 'none'
  /** scrollHeight（内容自然高；定高裁切时仍可 > reserve） */
  contentPx: number
  /** layout：candidates.h − reserve；正=仍顶开布局（height 锁时应≈0） */
  overrunPx: number
  /** 内容相对预留：scrollHeight − reserve（残差裁切量） */
  contentOverrunPx: number
  /** 三槽已挂 */
  chromeMounted: boolean
  /** 预留已挂（class / data-cls） */
  reserveMounted: boolean
  /** 挂载顺序：有三槽则必须同时有预留（同帧） */
  orderOk: boolean
  /** `.recall-body` 视口 top（滚动祖先；无则 null） */
  scrollRegionTop: number | null
  /** `.recall-body` scrollTop（无则 null） */
  bodyScrollTop: number | null
}

export type RoundGeometryDiff = {
  stageFrom: RoundGeometryStage
  stageTo: RoundGeometryStage
  heightDeltas: Record<string, number>
  topDeltas: Record<string, number>
  /** 三槽 top 平均位移（正=下移） */
  chromeTopDelta: number
  /**
   * 推挤源：在三槽之上且高度变化与 chromeTopDelta 同号、|Δh| 最大的区。
   * 无位移或无法归因时 null。
   */
  pushSource: string | null
  /** 后帧预留顶开（candidates 仍为源时有意义） */
  overrunPx: number
  contentOverrunPx: number
  /** 后帧分卡高 */
  cardHeights: number[]
  reservePx: number | null
  reserveKind: 'height' | 'min-height' | 'none'
  reserveOn: 'ol' | 'block' | 'none'
  contentPx: number
  chromeMounted: boolean
  reserveMounted: boolean
  orderOk: boolean
  scrollRegionTop: number | null
  bodyScrollTop: number | null
  /** 相邻帧：scrollRegionTop 差 */
  scrollRegionTopDelta: number | null
  /** 相邻帧：bodyScrollTop 差 */
  bodyScrollTopDelta: number | null
}

const RING_MAX = 48
const EMPTY: RegionRect = { present: false, top: 0, height: 0 }

/** 三槽之上可能推挤的区（顺序无关；比 |Δh|） */
const ABOVE_CHROME_REGIONS = ['pending', 'leading', 'candidates', 'turn'] as const

let ring: RoundGeometrySnapshot[] = []
let lastFingerprint = ''
let mo: MutationObserver | null = null
let settleTimer: ReturnType<typeof setTimeout> | null = null
/** 五轮：MO 微任务早于 paint → 双 rAF 排到相邻帧再采 */
let paintSampleRaf1: number | null = null
let paintSampleRaf2: number | null = null
let installed = false

function queryRecallScrollBody(root: ParentNode): HTMLElement | null {
  const el =
    root instanceof Element
      ? root.querySelector('.recall-body')
      : (root as Document).querySelector?.('.recall-body')
  return el instanceof HTMLElement ? el : null
}

function readRect(el: Element | null): RegionRect {
  if (!el || !(el instanceof HTMLElement)) {
    return { ...EMPTY }
  }
  const r = el.getBoundingClientRect()
  return { present: true, top: r.top, height: r.height }
}

/** 解析 computed 长度（px）；auto/none/0/解析失败 → null（0px 记 0） */
export function parseCssPxLength(raw: string): number | null {
  const trimmed = raw.trim()
  if (!trimmed || trimmed === 'auto' || trimmed === 'none' || trimmed === '0px') {
    return trimmed === '0px' ? 0 : null
  }
  const m = /^(-?\d+(?:\.\d+)?)px$/.exec(trimmed)
  if (!m) {
    return null
  }
  return Number(m[1])
}

export type ReserveRead = {
  reservePx: number | null
  reserveKind: 'height' | 'min-height' | 'none'
  reserveOn: 'ol' | 'block' | 'none'
}

/**
 * 读预留：优先 height（四轮定高），再 min-height；先 ol 再 block。
 */
export function readReserveGeometry(candEl: HTMLElement | null): ReserveRead {
  if (!candEl) {
    return { reservePx: null, reserveKind: 'none', reserveOn: 'none' }
  }
  const block =
    candEl.closest('.assistant-turn-candidates-block') instanceof HTMLElement
      ? (candEl.closest('.assistant-turn-candidates-block') as HTMLElement)
      : null
  const hosts: Array<{ el: HTMLElement; on: 'ol' | 'block' }> = [{ el: candEl, on: 'ol' }]
  if (block) {
    hosts.push({ el: block, on: 'block' })
  }
  try {
    for (const host of hosts) {
      const cs = getComputedStyle(host.el)
      const h = parseCssPxLength(cs.height)
      if (h != null && h > 0) {
        // 仅当挂了 reserve / sane 定高类才认 height（避免普通 auto 算成 content 高）
        const locked =
          host.el.classList.contains('assistant-turn-candidates--chrome-reserve') ||
          host.el.classList.contains('assistant-turn-candidates--sane-geometry') ||
          host.el.classList.contains('assistant-turn-candidates-block--chrome-reserve')
        if (locked) {
          return { reservePx: h, reserveKind: 'height', reserveOn: host.on }
        }
      }
      const mh = parseCssPxLength(cs.minHeight)
      if (mh != null && mh > 0) {
        const reserved =
          host.el.classList.contains('assistant-turn-candidates--chrome-reserve') ||
          host.el.classList.contains('assistant-turn-candidates--sane-geometry-floor') ||
          host.el.classList.contains('assistant-turn-candidates-block--chrome-reserve')
        if (reserved) {
          return { reservePx: mh, reserveKind: 'min-height', reserveOn: host.on }
        }
      }
    }
  } catch {
    return { reservePx: null, reserveKind: 'none', reserveOn: 'none' }
  }
  return { reservePx: null, reserveKind: 'none', reserveOn: 'none' }
}

function readCardHeights(candEl: HTMLElement | null): number[] {
  if (!candEl) {
    return []
  }
  const out: number[] = []
  for (const li of candEl.querySelectorAll(':scope > li')) {
    if (li instanceof HTMLElement) {
      out.push(li.getBoundingClientRect().height)
    }
  }
  return out
}

function queryLatestAssistantTurn(root: ParentNode): HTMLElement | null {
  const turns = root.querySelectorAll('.conversation-turn--assistant')
  if (turns.length === 0) {
    return null
  }
  return turns[turns.length - 1] as HTMLElement
}

/**
 * 从文档（或测试 fixture 根）采集一帧回合几何。
 * 优先最新助手回合；无则仍采全局 pending。
 */
export function captureRoundGeometrySnapshot(
  root: ParentNode,
  stage: RoundGeometryStage,
  nowMs: number = typeof performance !== 'undefined' ? performance.now() : Date.now()
): RoundGeometrySnapshot {
  const turnEl = queryLatestAssistantTurn(root)
  const pendingEl =
    turnEl?.querySelector('.assistant-turn--pending') ??
    root.querySelector('.conversation-turn--assistant .assistant-turn--pending')
  const scope: ParentNode = turnEl ?? root
  const leading = scope.querySelector('[data-testid="assistant-turn-leading"]')
  const candidates =
    scope.querySelector('[data-testid="assistant-turn-candidates"]') ??
    scope.querySelector('.assistant-turn-candidates')
  const showMore = scope.querySelector('[data-testid="assistant-turn-show-more"]')
  const afterCards = scope.querySelector('[data-testid="assistant-turn-after-cards"]')
  const quickFeedback = scope.querySelector('[data-testid="assistant-turn-quick-feedback"]')

  const candEl = candidates instanceof HTMLElement ? candidates : null
  const cardCount = candEl
    ? candEl.querySelectorAll(':scope > li:not(.assistant-turn-candidate-slot--placeholder)').length
    : 0
  const candidatesRect = readRect(candidates)
  const reserveRead = readReserveGeometry(candEl)
  const reservePx = reserveRead.reservePx
  const contentPx = candEl ? candEl.scrollHeight : 0
  const overrunPx =
    reservePx != null && candidatesRect.present ? Math.max(0, candidatesRect.height - reservePx) : 0
  const contentOverrunPx =
    reservePx != null && contentPx > 0 ? Math.max(0, contentPx - reservePx) : 0
  const chromeReserve = Boolean(
    candEl?.classList.contains('assistant-turn-candidates--chrome-reserve') ||
    candEl?.getAttribute('data-cls-chrome-reserve') === '1'
  )
  const showMoreRect = readRect(showMore)
  const afterCardsRect = readRect(afterCards)
  const quickFeedbackRect = readRect(quickFeedback)
  const chromeMounted = showMoreRect.present || afterCardsRect.present || quickFeedbackRect.present
  const reserveMounted = chromeReserve || reserveRead.reserveKind !== 'none'
  // 有三槽必须同时有预留；无三槽则 order 不判负
  const orderOk = !chromeMounted || reserveMounted
  const scrollBody = queryRecallScrollBody(root)
  const scrollRegionTop = scrollBody ? scrollBody.getBoundingClientRect().top : null
  const bodyScrollTop = scrollBody ? scrollBody.scrollTop : null

  return {
    t: nowMs,
    stage,
    turn: readRect(turnEl),
    pending: readRect(pendingEl instanceof Element ? pendingEl : null),
    leading: readRect(leading),
    candidates: candidatesRect,
    showMore: showMoreRect,
    afterCards: afterCardsRect,
    quickFeedback: quickFeedbackRect,
    saneLock: Boolean(candEl?.classList.contains('assistant-turn-candidates--sane-geometry')),
    saneFloor: Boolean(
      candEl?.classList.contains('assistant-turn-candidates--sane-geometry-floor')
    ),
    chromeReserve,
    cardCount,
    cardHeights: readCardHeights(candEl),
    reservePx,
    reserveKind: reserveRead.reserveKind,
    reserveOn: reserveRead.reserveOn,
    contentPx,
    overrunPx,
    contentOverrunPx,
    chromeMounted,
    reserveMounted,
    orderOk,
    scrollRegionTop,
    bodyScrollTop
  }
}

function regionDelta(prev: RegionRect, next: RegionRect): { height: number; top: number } {
  if (!prev.present && !next.present) {
    return { height: 0, top: 0 }
  }
  if (!prev.present && next.present) {
    return { height: next.height, top: next.top }
  }
  if (prev.present && !next.present) {
    return { height: -prev.height, top: 0 }
  }
  return { height: next.height - prev.height, top: next.top - prev.top }
}

/**
 * 两帧差分：标出三槽位移与上方谁在长高。
 */
export function diffRoundGeometry(
  prev: RoundGeometrySnapshot,
  next: RoundGeometrySnapshot
): RoundGeometryDiff {
  const keys = [
    'turn',
    'pending',
    'leading',
    'candidates',
    'showMore',
    'afterCards',
    'quickFeedback'
  ] as const
  const heightDeltas: Record<string, number> = {}
  const topDeltas: Record<string, number> = {}
  for (const key of keys) {
    const d = regionDelta(prev[key], next[key])
    heightDeltas[key] = d.height
    topDeltas[key] = d.top
  }

  const chromeTops: number[] = []
  for (const key of ['showMore', 'afterCards', 'quickFeedback'] as const) {
    if (prev[key].present && next[key].present) {
      chromeTops.push(topDeltas[key] ?? 0)
    }
  }
  const chromeTopDelta =
    chromeTops.length > 0 ? chromeTops.reduce((a, b) => a + b, 0) / chromeTops.length : 0

  let pushSource: string | null = null
  if (Math.abs(chromeTopDelta) >= 0.5) {
    const sign = Math.sign(chromeTopDelta)
    let best = 0
    for (const key of ABOVE_CHROME_REGIONS) {
      const dh = heightDeltas[key] ?? 0
      if (Math.sign(dh) !== sign) {
        continue
      }
      if (Math.abs(dh) > Math.abs(best)) {
        best = dh
        pushSource = key
      }
    }
  }

  const scrollRegionTopDelta =
    prev.scrollRegionTop != null && next.scrollRegionTop != null
      ? next.scrollRegionTop - prev.scrollRegionTop
      : null
  const bodyScrollTopDelta =
    prev.bodyScrollTop != null && next.bodyScrollTop != null
      ? next.bodyScrollTop - prev.bodyScrollTop
      : null

  return {
    stageFrom: prev.stage,
    stageTo: next.stage,
    heightDeltas,
    topDeltas,
    chromeTopDelta,
    pushSource,
    overrunPx: next.overrunPx,
    contentOverrunPx: next.contentOverrunPx,
    cardHeights: next.cardHeights,
    reservePx: next.reservePx,
    reserveKind: next.reserveKind,
    reserveOn: next.reserveOn,
    contentPx: next.contentPx,
    chromeMounted: next.chromeMounted,
    reserveMounted: next.reserveMounted,
    orderOk: next.orderOk,
    scrollRegionTop: next.scrollRegionTop,
    bodyScrollTop: next.bodyScrollTop,
    scrollRegionTopDelta,
    bodyScrollTopDelta
  }
}

function formatRect(r: RegionRect): string {
  if (!r.present) {
    return '—'
  }
  return `t=${r.top.toFixed(1)} h=${r.height.toFixed(1)}`
}

/** 单行可读；供 console / 单测对拍 */
export function formatRoundGeometrySnapshotLine(snap: RoundGeometrySnapshot): string {
  const cards =
    snap.cardHeights.length > 0 ? snap.cardHeights.map(h => h.toFixed(0)).join('/') : '—'
  return [
    `[yiveno][cls-round-geo] stage=${snap.stage}`,
    `t=${snap.t.toFixed(1)}`,
    `cards=${snap.cardCount}`,
    `lock=${snap.saneLock ? 1 : 0}`,
    `floor=${snap.saneFloor ? 1 : 0}`,
    `reserve=${snap.chromeReserve ? 1 : 0}`,
    `reserveKind=${snap.reserveKind}`,
    `reserveOn=${snap.reserveOn}`,
    `reservePx=${snap.reservePx != null ? snap.reservePx.toFixed(1) : '—'}`,
    `contentPx=${snap.contentPx.toFixed(1)}`,
    `overrun=${snap.overrunPx.toFixed(1)}`,
    `contentOver=${snap.contentOverrunPx.toFixed(1)}`,
    `chrome=${snap.chromeMounted ? 1 : 0}`,
    `orderOk=${snap.orderOk ? 1 : 0}`,
    `liH=${cards}`,
    `scrollRegionTop=${snap.scrollRegionTop != null ? snap.scrollRegionTop.toFixed(1) : '—'}`,
    `bodyScrollTop=${snap.bodyScrollTop != null ? snap.bodyScrollTop.toFixed(1) : '—'}`,
    `turn=${formatRect(snap.turn)}`,
    `pending=${formatRect(snap.pending)}`,
    `leading=${formatRect(snap.leading)}`,
    `candidates=${formatRect(snap.candidates)}`,
    `showMore=${formatRect(snap.showMore)}`,
    `afterCards=${formatRect(snap.afterCards)}`,
    `feedback=${formatRect(snap.quickFeedback)}`
  ].join(' ')
}

export function formatRoundGeometryDiffLine(diff: RoundGeometryDiff): string {
  const h = Object.entries(diff.heightDeltas)
    .filter(([, v]) => Math.abs(v) >= 0.5)
    .map(([k, v]) => `${k}${v >= 0 ? '+' : ''}${v.toFixed(1)}`)
    .join(',')
  const li = diff.cardHeights.length > 0 ? diff.cardHeights.map(v => v.toFixed(0)).join('/') : '—'
  return [
    `[yiveno][cls-round-geo] diff`,
    `${diff.stageFrom}→${diff.stageTo}`,
    `chromeTopΔ=${diff.chromeTopDelta.toFixed(1)}`,
    `pushSource=${diff.pushSource ?? '—'}`,
    `Δh=${h || '—'}`,
    `reserveKind=${diff.reserveKind}`,
    `reserveOn=${diff.reserveOn}`,
    `reservePx=${diff.reservePx != null ? diff.reservePx.toFixed(1) : '—'}`,
    `contentPx=${diff.contentPx.toFixed(1)}`,
    `overrun=${diff.overrunPx.toFixed(1)}`,
    `contentOver=${diff.contentOverrunPx.toFixed(1)}`,
    `orderOk=${diff.orderOk ? 1 : 0}`,
    `liH=${li}`,
    `scrollRegionTopΔ=${diff.scrollRegionTopDelta != null ? diff.scrollRegionTopDelta.toFixed(1) : '—'}`,
    `bodyScrollTopΔ=${diff.bodyScrollTopDelta != null ? diff.bodyScrollTopDelta.toFixed(1) : '—'}`
  ].join(' ')
}

function fingerprint(snap: RoundGeometrySnapshot): string {
  return [
    snap.stage,
    snap.cardCount,
    snap.saneLock ? 1 : 0,
    snap.saneFloor ? 1 : 0,
    snap.pending.present ? 1 : 0,
    snap.leading.present ? 1 : 0,
    snap.candidates.present ? 1 : 0,
    snap.showMore.present ? 1 : 0,
    Math.round(snap.candidates.height),
    Math.round(snap.leading.height),
    Math.round(snap.showMore.top)
  ].join('|')
}

function inferStage(root: ParentNode, prev: RoundGeometrySnapshot | null): RoundGeometryStage {
  const snap = captureRoundGeometrySnapshot(root, 'mutation')
  if (snap.pending.present && !prev?.pending.present) {
    return 'pending_mount'
  }
  if (snap.showMore.present && !prev?.showMore.present) {
    return 'chrome_mount'
  }
  if (snap.saneFloor && prev && prev.saneLock && !prev.saneFloor) {
    return 'retain_unlock'
  }
  if (!snap.saneLock && prev?.saneLock && snap.cardCount > 1) {
    return 'retain_unlock'
  }
  if (
    snap.leading.present &&
    snap.leading.height > 0 &&
    !(prev?.leading.present && prev.leading.height > 0)
  ) {
    return 'understanding_row'
  }
  if (snap.cardCount > 0 && (prev?.cardCount ?? 0) === 0) {
    return 'cards_first_frame'
  }
  if (snap.cardCount > 0 && prev && prev.cardCount > 0 && snap.cardCount === prev.cardCount) {
    const dh = Math.abs(snap.candidates.height - prev.candidates.height)
    if (dh >= 1) {
      return 'cards_settled'
    }
  }
  return 'mutation'
}

function pushSnapshot(snap: RoundGeometrySnapshot, opts?: { forceLog?: boolean }): void {
  const fp = fingerprint(snap)
  const prev = ring.length > 0 ? ring[ring.length - 1]! : null
  if (!opts?.forceLog && fp === lastFingerprint && snap.stage === 'mutation') {
    return
  }
  lastFingerprint = fp
  ring.push(snap)
  if (ring.length > RING_MAX) {
    ring = ring.slice(-RING_MAX)
  }
  logger.info('DevProbe', formatRoundGeometrySnapshotLine(snap), {
    stage: snap.stage,
    cardCount: snap.cardCount,
    saneLock: snap.saneLock,
    saneFloor: snap.saneFloor
  })
  if (prev) {
    const diff = diffRoundGeometry(prev, snap)
    if (
      Math.abs(diff.chromeTopDelta) >= 0.5 ||
      Object.values(diff.heightDeltas).some(v => Math.abs(v) >= 1)
    ) {
      logger.info('DevProbe', formatRoundGeometryDiffLine(diff), {
        pushSource: diff.pushSource,
        chromeTopDelta: diff.chromeTopDelta
      })
    }
  }
}

/** 供单测 / Probe Console：只读环 */
export function getRoundGeometryTimeline(): readonly RoundGeometrySnapshot[] {
  return ring
}

export function clearRoundGeometryTimeline(): void {
  ring = []
  lastFingerprint = ''
}

/**
 * layout-shift 到达时：再采一帧并与上一帧差分，标推挤源。
 * 返回 diff（无历史则 null）；仅 DEV 调用。
 */
export function correlateLayoutShiftWithRoundGeometry(
  root: ParentNode = document
): RoundGeometryDiff | null {
  const prev = ring.length > 0 ? ring[ring.length - 1]! : null
  const snap = captureRoundGeometrySnapshot(root, 'shift_correlate')
  pushSnapshot(snap, { forceLog: true })
  if (!prev) {
    return null
  }
  return diffRoundGeometry(prev, snap)
}

function scheduleCardsSettled(root: ParentNode): void {
  if (settleTimer != null) {
    clearTimeout(settleTimer)
  }
  // 双 rAF + 短延迟：首帧后字体/图/内容落定
  settleTimer = setTimeout(() => {
    settleTimer = null
    const snap = captureRoundGeometrySnapshot(root, 'cards_settled')
    if (snap.cardCount > 0) {
      pushSnapshot(snap)
    }
  }, 64)
}

function onDomMutated(): void {
  if (typeof document === 'undefined') {
    return
  }
  const prev = ring.length > 0 ? ring[ring.length - 1]! : null
  const stage = inferStage(document, prev)
  const snap = captureRoundGeometrySnapshot(document, stage)
  pushSnapshot(snap)
  if (stage === 'cards_first_frame' || stage === 'retain_unlock' || stage === 'chrome_mount') {
    scheduleCardsSettled(document)
  }
}

/** 双 rAF：等布局/paint 后再采，与相邻帧差分对齐（禁 MO 微任务漏报）。 */
function schedulePaintAlignedSample(): void {
  if (typeof requestAnimationFrame !== 'function') {
    onDomMutated()
    return
  }
  if (paintSampleRaf1 != null) {
    cancelAnimationFrame(paintSampleRaf1)
    paintSampleRaf1 = null
  }
  if (paintSampleRaf2 != null) {
    cancelAnimationFrame(paintSampleRaf2)
    paintSampleRaf2 = null
  }
  paintSampleRaf1 = requestAnimationFrame(() => {
    paintSampleRaf1 = null
    paintSampleRaf2 = requestAnimationFrame(() => {
      paintSampleRaf2 = null
      onDomMutated()
    })
  })
}

/**
 * 挂载 DOM 观察；幂等。须在 `import.meta.env.DEV` 下由 installClsProbe 调用。
 */
export function installRoundGeometryTimeline(): void {
  if (!import.meta.env.DEV) {
    return
  }
  if (installed) {
    return
  }
  if (typeof MutationObserver === 'undefined' || typeof document === 'undefined') {
    return
  }
  installed = true
  mo = new MutationObserver(() => {
    schedulePaintAlignedSample()
  })
  mo.observe(document.documentElement, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['class', 'data-testid']
  })
  // 首帧（亦走 paint 对齐）
  schedulePaintAlignedSample()
  logger.info('DevProbe', '回合几何时间线已挂载', { ringMax: RING_MAX })

  // DEV 控制台：__yivenoClsRoundTimeline.dump()
  try {
    const g = globalThis as typeof globalThis & {
      __yivenoClsRoundTimeline?: {
        dump: () => RoundGeometrySnapshot[]
        clear: () => void
        correlate: () => RoundGeometryDiff | null
      }
    }
    g.__yivenoClsRoundTimeline = {
      dump: () => [...ring],
      clear: clearRoundGeometryTimeline,
      correlate: () => correlateLayoutShiftWithRoundGeometry(document)
    }
  } catch {
    // 忽略
  }
}
