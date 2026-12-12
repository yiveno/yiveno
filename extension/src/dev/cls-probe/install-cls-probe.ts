/**
 * DEV-only：扩展页挂 PerformanceObserver(layout-shift)。
 * 生产构建：`import.meta.env.DEV` 为 false → 引用方 DCE 剔除本模块。
 */

import { appendClsProbeEntry, type ClsProbeEntry } from '@/dev/cls-probe/cls-probe-aggregate'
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

function resolvePageId(): string {
  try {
    const path = typeof location !== 'undefined' ? location.pathname : ''
    const file = path.split('/').filter(Boolean).pop() ?? path
    return file || 'unknown'
  } catch {
    return 'unknown'
  }
}

function entryFromShift(shift: LayoutShiftLike, page: string): ClsProbeEntry {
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
    page
  }
}

function enqueuePersist(entry: ClsProbeEntry): void {
  writeChain = writeChain
    .then(async () => {
      const prev = await readClsProbeState()
      const { state, warns } = appendClsProbeEntry(prev, entry)
      await writeClsProbeState(state)

      logger.info('DevProbe', 'CLS layout-shift', {
        value: entry.value,
        startTime: entry.startTime,
        hadRecentInput: entry.hadRecentInput,
        sources: entry.sources,
        page: entry.page,
        cumulativeScore: state.cumulativeScore
      })

      if (warns.includes('single')) {
        console.warn('[yiveno][cls-probe] 单条 layout-shift > 0.01', {
          value: entry.value,
          page: entry.page,
          sources: entry.sources,
          hadRecentInput: entry.hadRecentInput
        })
      }
      if (warns.includes('cumulative')) {
        console.warn('[yiveno][cls-probe] 累计 CLS > 0.05', {
          cumulativeScore: state.cumulativeScore,
          page: entry.page
        })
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
  const page = resolvePageId()

  try {
    observer = new PerformanceObserver(list => {
      for (const raw of list.getEntries()) {
        const shift = raw as LayoutShiftLike
        if (typeof shift.value !== 'number' || typeof shift.hadRecentInput !== 'boolean') {
          continue
        }
        enqueuePersist(entryFromShift(shift, page))
      }
    })
    observer.observe({ type: 'layout-shift', buffered: true })
    logger.info('DevProbe', 'CLS 探针已挂载', { page })
  } catch (error) {
    installed = false
    observer = null
    logger.warn('DevProbe', 'CLS 探针挂载失败', { error })
  }
}
