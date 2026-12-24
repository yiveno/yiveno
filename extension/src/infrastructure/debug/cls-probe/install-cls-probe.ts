/**
 * DEV-only：扩展页挂 PerformanceObserver（CLS + LoAF + INP 事件）。
 * 原始样本 sendMessage → SW 共享聚合器（双 sink）；页侧不做第二层聚合。
 * 生产构建：`import.meta.env.DEV` 为 false → 引用方 DCE 剔除本模块。
 */

import { resolveClsProbePageId } from '@/infrastructure/debug/cls-probe/cls-probe-page-id'
import {
  correlateLayoutShiftWithRoundGeometry,
  installRoundGeometryTimeline
} from '@/infrastructure/debug/cls-probe/cls-round-geometry-timeline'
import { describeClsSourceNode } from '@/infrastructure/debug/cls-probe/cls-probe-selector'
import { logger } from '@/infrastructure/logging/logger'

type LayoutShiftLike = PerformanceEntry & {
  value: number
  hadRecentInput: boolean
  sources?: ReadonlyArray<{ node?: Node | null }>
}

/** LoAF（long-animation-frame）最小 shape。 */
type LongAnimationFrameLike = PerformanceEntry & {
  duration: number
  blockingDuration?: number
  scripts?: ReadonlyArray<{ invoker?: string; sourceURL?: string; duration?: number }>
}

/** Event Timing（INP 归因）最小 shape。 */
type PerformanceEventTimingLike = PerformanceEntry & {
  duration: number
  name: string
  interactionId?: number
  target?: Node | null
}

let installed = false
const observers: PerformanceObserver[] = []
/** 本页文档实例 id（累计按文档隔离） */
let documentId = ''

function createDocumentId(): string {
  const origin =
    typeof performance !== 'undefined' && typeof performance.timeOrigin === 'number'
      ? performance.timeOrigin
      : Date.now()
  return `doc:${origin}:${crypto.randomUUID().slice(0, 8)}`
}

function resolvePageId(): string {
  try {
    const path = typeof location !== 'undefined' ? location.pathname : ''
    const search = typeof location !== 'undefined' ? location.search : ''
    return resolveClsProbePageId(path, search)
  } catch {
    return 'unknown'
  }
}

function sourcesLookLikeAfterCardsChrome(sources: readonly string[]): boolean {
  const blob = sources.join(' ')
  return (
    blob.includes('after-cards') || blob.includes('quick-feedback') || blob.includes('show-more')
  )
}

function sendProbeSample(payload: Record<string, unknown>): void {
  try {
    const sent = chrome.runtime.sendMessage({
      scope: 'background',
      type: 'DEV_PROBE_SAMPLE',
      payload
    }) as void | Promise<unknown>
    if (sent && typeof (sent as Promise<unknown>).then === 'function') {
      void (sent as Promise<unknown>).catch(() => {
        logger.warn('DevProbe', '性能探针样本送 SW 失败', { reasonKind: 'promise' })
      })
    }
  } catch {
    logger.warn('DevProbe', '性能探针样本送 SW 同步失败', { reasonKind: 'sync' })
  }
}

function sendClsSample(shift: LayoutShiftLike, page: string, docId: string): void {
  const sources: string[] = []
  for (const src of shift.sources ?? []) {
    const sel = describeClsSourceNode(src.node)
    if (sel) {
      sources.push(sel)
    }
  }
  // 三槽同源 shift：先采回合几何差分，标推挤源（仅 DEV console；不上报新字段）
  if (!shift.hadRecentInput && sourcesLookLikeAfterCardsChrome(sources)) {
    try {
      const diff = correlateLayoutShiftWithRoundGeometry(document)
      if (diff && (diff.pushSource || Math.abs(diff.chromeTopDelta) >= 0.5 || !diff.orderOk)) {
        logger.info(
          'DevProbe',
          `[yiveno][cls-round-geo] shift→pushSource=${diff.pushSource ?? '—'} chromeTopΔ=${diff.chromeTopDelta.toFixed(1)} reserveKind=${diff.reserveKind} reserveOn=${diff.reserveOn} reservePx=${diff.reservePx != null ? diff.reservePx.toFixed(1) : '—'} contentPx=${diff.contentPx.toFixed(1)} overrun=${diff.overrunPx.toFixed(1)} contentOver=${diff.contentOverrunPx.toFixed(1)} orderOk=${diff.orderOk ? 1 : 0} liH=${diff.cardHeights.map(h => h.toFixed(0)).join('/') || '—'} value=${shift.value}`,
          {
            pushSource: diff.pushSource,
            chromeTopDelta: diff.chromeTopDelta,
            overrunPx: diff.overrunPx,
            contentOverrunPx: diff.contentOverrunPx,
            reservePx: diff.reservePx,
            reserveKind: diff.reserveKind,
            reserveOn: diff.reserveOn,
            contentPx: diff.contentPx,
            orderOk: diff.orderOk,
            chromeMounted: diff.chromeMounted,
            reserveMounted: diff.reserveMounted,
            cardHeights: diff.cardHeights,
            value: shift.value
          }
        )
      }
    } catch {
      // 忽略：时间线失败不影响 CLS 上报
    }
  }
  sendProbeSample({
    probeId: 'cls-probe',
    value: shift.value,
    startTime: shift.startTime,
    recordedAt: Date.now(),
    hadRecentInput: shift.hadRecentInput,
    sources,
    page,
    documentId: docId
  })
}

function sendLoafSample(entry: LongAnimationFrameLike, page: string, docId: string): void {
  const topScript = entry.scripts?.[0]
  logger.info('DevProbe', '[yiveno][loaf] 长动画帧', {
    duration: entry.duration,
    blockingDuration: entry.blockingDuration,
    invoker: topScript?.invoker,
    sourceURL: topScript?.sourceURL,
    scriptDuration: topScript?.duration,
    page,
    documentId: docId
  })
  sendProbeSample({
    probeId: 'loaf-probe',
    duration: entry.duration,
    blockingDuration: entry.blockingDuration ?? 0,
    startTime: entry.startTime,
    recordedAt: Date.now(),
    invoker: topScript?.invoker ?? '',
    sourceURL: topScript?.sourceURL ?? '',
    page,
    documentId: docId
  })
}

function sendInpSample(entry: PerformanceEventTimingLike, page: string, docId: string): void {
  const targetSel = describeClsSourceNode(entry.target ?? null)
  logger.info('DevProbe', '[yiveno][inp] 慢交互', {
    name: entry.name,
    duration: entry.duration,
    interactionId: entry.interactionId,
    target: targetSel,
    page,
    documentId: docId
  })
  sendProbeSample({
    probeId: 'inp-probe',
    name: entry.name,
    duration: entry.duration,
    startTime: entry.startTime,
    recordedAt: Date.now(),
    interactionId: entry.interactionId ?? 0,
    target: targetSel ?? '',
    page,
    documentId: docId
  })
}

function tryObserve(
  type: string,
  options: PerformanceObserverInit,
  onEntry: (entry: PerformanceEntry) => void
): void {
  try {
    const observer = new PerformanceObserver(list => {
      for (const entry of list.getEntries()) {
        onEntry(entry)
      }
    })
    observer.observe(options)
    observers.push(observer)
  } catch (error) {
    logger.warn('DevProbe', `性能探针观察 ${type} 失败（环境可能不支持）`, { type, error })
  }
}

/**
 * 在扩展页入口挂载；幂等。非 DEV 时 no-op。
 * 挂 layout-shift（CLS）+ long-animation-frame（LoAF）+ event（INP 归因）。
 */
export function installClsProbe(): void {
  if (!import.meta.env.DEV) {
    return
  }
  if (installed) {
    return
  }

  installed = true
  documentId = createDocumentId()
  const page = resolvePageId()

  tryObserve('layout-shift', { type: 'layout-shift', buffered: true }, raw => {
    const shift = raw as LayoutShiftLike
    if (typeof shift.value !== 'number' || typeof shift.hadRecentInput !== 'boolean') {
      return
    }
    sendClsSample(shift, page, documentId)
  })

  tryObserve('long-animation-frame', { type: 'long-animation-frame', buffered: true }, raw => {
    const loaf = raw as LongAnimationFrameLike
    if (typeof loaf.duration !== 'number' || loaf.duration < 50) {
      return
    }
    sendLoafSample(loaf, page, documentId)
  })

  tryObserve(
    'event',
    { type: 'event', buffered: true, durationThreshold: 40 } as PerformanceObserverInit,
    raw => {
      const ev = raw as PerformanceEventTimingLike
      if (typeof ev.duration !== 'number' || ev.duration < 40) {
        return
      }
      sendInpSample(ev, page, documentId)
    }
  )

  if (observers.length === 0) {
    installed = false
    documentId = ''
    logger.warn('DevProbe', '性能探针未挂上任何观察者')
    return
  }

  installRoundGeometryTimeline()
  logger.info('DevProbe', '性能探针已挂载（CLS + LoAF + INP）', {
    page,
    documentId,
    observerCount: observers.length
  })
}
