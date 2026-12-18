/**
 * DEV-only：扩展页挂 PerformanceObserver(layout-shift)。
 * 生产构建：`import.meta.env.DEV` 为 false → 引用方 DCE 剔除本模块。
 */

import {
  appendClsProbeEntry,
  isSameClsProbeSourceGroup,
  type ClsProbeEntryInput
} from '@/dev/cls-probe/cls-probe-aggregate'
import { formatClsProbeWarnLine } from '@/dev/cls-probe/cls-probe-format'
import { resolveClsProbePageId } from '@/dev/cls-probe/cls-probe-page-id'
import { describeClsSourceNode } from '@/dev/cls-probe/cls-probe-selector'
import { readClsProbeState, writeClsProbeState } from '@/dev/cls-probe/cls-probe-store'
import { logger } from '@/infrastructure/logging/logger'

type LayoutShiftLike = PerformanceEntry & {
  value: number
  hadRecentInput: boolean
  sources?: ReadonlyArray<{ node?: Node | null }>
}

let installed = false
let observer: PerformanceObserver | null = null
/** 串行写 storage，避免并发丢条目 */
let writeChain: Promise<void> = Promise.resolve()
/** 本页文档实例 id（累计 warn 按文档隔离） */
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

function entryFromShift(shift: LayoutShiftLike, page: string, docId: string): ClsProbeEntryInput {
  const sources: string[] = []
  for (const src of shift.sources ?? []) {
    const sel = describeClsSourceNode(src.node)
    if (sel) {
      sources.push(sel)
    }
  }
  return {
    value: shift.value,
    startTime: shift.startTime,
    recordedAt: Date.now(),
    hadRecentInput: shift.hadRecentInput,
    sources,
    page,
    documentId: docId
  }
}

function enqueuePersist(entry: ClsProbeEntryInput): void {
  writeChain = writeChain
    .then(async () => {
      const prev = await readClsProbeState()
      const { state, warns, aggregated } = appendClsProbeEntry(prev, entry)
      await writeClsProbeState(state)

      const matched = state.entries.find(e => isSameClsProbeSourceGroup(e, entry))
      const repeatCount = matched?.repeatCount
      const maxValue = matched?.maxValue

      logger.info('DevProbe', aggregated ? 'CLS layout-shift（同源聚合）' : 'CLS layout-shift', {
        value: entry.value,
        startTime: entry.startTime,
        hadRecentInput: entry.hadRecentInput,
        sources: entry.sources,
        page: entry.page,
        documentId: entry.documentId,
        cumulativeScore: state.cumulativeScore,
        aggregated,
        ...(repeatCount != null ? { repeatCount } : {}),
        ...(maxValue != null ? { maxValue } : {})
      })

      const formatInput = {
        value: entry.value,
        cumulative: state.cumulativeScore,
        page: entry.page,
        sources: entry.sources,
        hadRecentInput: entry.hadRecentInput,
        startTime: entry.startTime,
        ...(repeatCount != null ? { repeatCount } : {}),
        ...(maxValue != null ? { maxValue } : {})
      }

      if (warns.includes('single')) {
        console.warn(formatClsProbeWarnLine('single', formatInput))
      }
      if (warns.includes('cumulative')) {
        console.warn(formatClsProbeWarnLine('cumulative', formatInput))
      }
    })
    .catch(error => {
      logger.warn('DevProbe', 'CLS 探针落盘失败', { error })
    })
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
        enqueuePersist(entryFromShift(shift, page, documentId))
      }
    })
    observer.observe({ type: 'layout-shift', buffered: true })
    logger.info('DevProbe', 'CLS 探针已挂载', { page, documentId })
  } catch (error) {
    installed = false
    observer = null
    documentId = ''
    logger.warn('DevProbe', 'CLS 探针挂载失败', { error })
  }
}
