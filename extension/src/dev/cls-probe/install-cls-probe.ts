/**
 * DEV-only：扩展页挂 PerformanceObserver(layout-shift)。
 * 原始样本 sendMessage → SW 共享聚合器（双 sink）；页侧不做第二层聚合。
 * 生产构建：`import.meta.env.DEV` 为 false → 引用方 DCE 剔除本模块。
 */

import { resolveClsProbePageId } from '@/dev/cls-probe/cls-probe-page-id'
import {
  correlateLayoutShiftWithRoundGeometry,
  installRoundGeometryTimeline
} from '@/dev/cls-probe/cls-round-geometry-timeline'
import { describeClsSourceNode } from '@/dev/cls-probe/cls-probe-selector'
import { logger } from '@/infrastructure/logging/logger'

type LayoutShiftLike = PerformanceEntry & {
  value: number
  hadRecentInput: boolean
  sources?: ReadonlyArray<{ node?: Node | null }>
}

let installed = false
let observer: PerformanceObserver | null = null
/** 本页文档实例 id（累计按文档隔离） */
let documentId = ''

function createDocumentId(): string {
  const origin =
    typeof performance !== 'undefined' && typeof performance.timeOrigin === 'number'
      ? performance.timeOrigin
      : Date.now()
  const suffix = Math.random().toString(36).slice(2, 10)
  return `doc:${origin}:${suffix}`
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

function sendSample(shift: LayoutShiftLike, page: string, docId: string): void {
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
  const payload: Record<string, unknown> = {
    probeId: 'cls-probe',
    value: shift.value,
    startTime: shift.startTime,
    recordedAt: Date.now(),
    hadRecentInput: shift.hadRecentInput,
    sources,
    page,
    documentId: docId
  }
  try {
    const sent = chrome.runtime.sendMessage({
      scope: 'background',
      type: 'DEV_PROBE_SAMPLE',
      payload
    }) as void | Promise<unknown>
    if (sent && typeof (sent as Promise<unknown>).then === 'function') {
      void (sent as Promise<unknown>).catch(() => {
        logger.warn('DevProbe', 'CLS 样本送 SW 失败', { reasonKind: 'promise' })
      })
    }
  } catch {
    logger.warn('DevProbe', 'CLS 样本送 SW 同步失败', { reasonKind: 'sync' })
  }
}

/**
 * 在扩展页入口挂载；幂等。非 DEV / 无 PerformanceObserver 时 no-op。
 */
export function installClsProbe(): void {
  if (!import.meta.env.DEV) {
    return
  }
  if (installed) {
    return
  }
  if (typeof PerformanceObserver === 'undefined') {
    return
  }

  installed = true
  documentId = createDocumentId()
  const page = resolvePageId()

  try {
    observer = new PerformanceObserver(list => {
      for (const raw of list.getEntries()) {
        const shift = raw as LayoutShiftLike
        if (typeof shift.value !== 'number' || typeof shift.hadRecentInput !== 'boolean') {
          continue
        }
        sendSample(shift, page, documentId)
      }
    })
    observer.observe({ type: 'layout-shift', buffered: true })
    installRoundGeometryTimeline()
    logger.info('DevProbe', 'CLS 探针已挂载（共享聚合 + 回合几何时间线）', {
      page,
      documentId
    })
  } catch (error) {
    installed = false
    observer = null
    documentId = ''
    logger.warn('DevProbe', 'CLS 探针挂载失败', { error })
  }
}
