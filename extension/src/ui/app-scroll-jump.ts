/**
 * AppScrollJump 纯逻辑：薄封装 design-tokens/scroll-jump（保留既有 APP_* 导出名）。
 */

import {
  SCROLL_JUMP_EDGE_THRESHOLD_PX,
  SCROLL_JUMP_RING_PATH_LENGTH,
  prefersReducedMotion,
  readScrollJumpGeometry,
  resolveScrollJumpMetrics,
  resolveScrollProgress,
  resolveScrollProgressDashLength,
  scrollJumpTargetToBottom,
  scrollJumpTargetToTop,
  type ScrollJumpTarget
} from '@yiveno/design-tokens/scroll-jump'

/** 挂到滚动目标：container-type:scroll-state（见 scroll-jump.css） */
export const SCROLL_JUMP_SCROLLER_CLASS = 'scroll-jump-scroller'

export { SCROLL_JUMP_RING_PATH_LENGTH }

/** @deprecated 请优先用 SCROLL_JUMP_EDGE_THRESHOLD_PX；保留别名兼容存量 import */
export const APP_SCROLL_JUMP_EDGE_THRESHOLD_PX = SCROLL_JUMP_EDGE_THRESHOLD_PX

export type AppScrollJumpTarget = ScrollJumpTarget

export const readAppScrollJumpGeometry = readScrollJumpGeometry
export const resolveAppScrollJumpMetrics = resolveScrollJumpMetrics
export { resolveScrollProgress, resolveScrollProgressDashLength }

export const scrollAppJumpTargetToTop = scrollJumpTargetToTop
export const scrollAppJumpTargetToBottom = scrollJumpTargetToBottom

/** 瞬时滚到底（用于虚拟列表真底收敛，避免 smooth 动画扫过千条未测行撑高 scrollHeight）。 */
export function scrollAppJumpTargetToBottomInstant(target: AppScrollJumpTarget | null): void {
  if (target == null) {
    return
  }
  if (target === 'document') {
    const geometry = readAppScrollJumpGeometry('document')
    window.scrollTo({ top: geometry?.maxScrollTop ?? 0, behavior: 'auto' })
    return
  }
  target.scrollTo({ top: target.scrollHeight, behavior: 'auto' })
}

export interface ScrollToTrueBottomOptions {
  signal?: AbortSignal | undefined
  /** 最大收敛轮次（防异常布局抖动死循环） */
  maxPasses?: number | undefined
  /** 距真底容差（px） */
  tolerancePx?: number | undefined
  /** 每轮瞬时滚底后等待虚拟列表渲染与 ResizeObserver 回写高度 */
  waitForLayout?: (() => Promise<void>) | undefined
}

const DEFAULT_TRUE_BOTTOM_MAX_PASSES = 10
const DEFAULT_TRUE_BOTTOM_TOLERANCE_PX = 2

/**
 * 虚拟列表真底收敛：每轮瞬时跳到当前 scrollHeight，等待一帧虚拟窗口渲染与 RO 回写实测行高，
 * 若 scrollHeight 增长或距底 > tolerancePx 则续跳，直至稳定到达真底部或被用户中止。
 */
export async function scrollAppJumpTargetToTrueBottom(
  target: AppScrollJumpTarget | null,
  options: ScrollToTrueBottomOptions = {}
): Promise<boolean> {
  if (target == null || options.signal?.aborted) {
    return false
  }
  const maxPasses = Math.max(1, Math.trunc(options.maxPasses ?? DEFAULT_TRUE_BOTTOM_MAX_PASSES))
  const tolerancePx = Math.max(0, options.tolerancePx ?? DEFAULT_TRUE_BOTTOM_TOLERANCE_PX)
  const waitForLayout =
    options.waitForLayout ??
    (() =>
      new Promise<void>(resolve => {
        if (typeof requestAnimationFrame === 'function') {
          requestAnimationFrame(() => resolve())
        } else {
          setTimeout(resolve, 16)
        }
      }))

  for (let pass = 0; pass < maxPasses; pass += 1) {
    if (options.signal?.aborted) {
      return false
    }
    const before = readAppScrollJumpGeometry(target)
    if (!before) {
      return false
    }
    scrollAppJumpTargetToBottomInstant(target)
    await waitForLayout()
    if (options.signal?.aborted) {
      return false
    }
    const after = readAppScrollJumpGeometry(target)
    if (!after) {
      return false
    }
    const remainingPx = Math.max(0, after.maxScrollTop - after.scrollTop)
    const heightDeltaPx = Math.abs(after.scrollHeight - before.scrollHeight)
    if (remainingPx <= tolerancePx && heightDeltaPx <= tolerancePx) {
      return true
    }
  }

  return !options.signal?.aborted
}

/** 测试/探针：当前是否会走瞬时跳（reduced-motion）。 */
export function appScrollJumpUsesInstantBehavior(): boolean {
  return prefersReducedMotion()
}

/** 分页列表置底续载进度：分母已知且 >0 才给 counted，否则走 indeterminate。 */
export type ScrollJumpBottomProgress =
  { mode: 'counted'; loaded: number; total: number } | { mode: 'indeterminate' }

/**
 * 格式化分页置底续载进度。
 * - 仅 totalCount 为有限正整数且 loadedCount 有效时返回 counted
 * - 分子单调不回退（prevLoaded 兜底），且不超过 total
 */
export function formatScrollJumpBottomProgress(
  loadedCount: number | undefined,
  totalCount: number | null | undefined,
  prevLoaded = 0
): ScrollJumpBottomProgress {
  if (
    typeof totalCount === 'number' &&
    Number.isFinite(totalCount) &&
    Math.floor(totalCount) > 0 &&
    typeof loadedCount === 'number' &&
    Number.isFinite(loadedCount) &&
    loadedCount >= 0
  ) {
    const safeTotal = Math.floor(totalCount)
    const floorPrev = Number.isFinite(prevLoaded) && prevLoaded > 0 ? Math.floor(prevLoaded) : 0
    const safeLoaded = Math.min(Math.max(Math.floor(loadedCount), floorPrev), safeTotal)
    return { mode: 'counted', loaded: safeLoaded, total: safeTotal }
  }
  return { mode: 'indeterminate' }
}

const USER_SCROLL_ABORT_KEYS = new Set([
  'ArrowUp',
  'ArrowDown',
  'PageUp',
  'PageDown',
  'Home',
  'End',
  ' ',
  'Spacebar'
])

/** 会主动改变滚动位置的键盘按键：续载期间按下即中止循环，不与用户抢滚动位置。 */
export function isUserScrollAbortKey(key: string): boolean {
  return USER_SCROLL_ABORT_KEYS.has(key)
}

export type PaginatedJumpToBottomOutcome = 'completed' | 'aborted' | 'failed'

export interface PaginatedJumpToBottomOptions {
  signal: AbortSignal
  /** 是否仍有未加载页 */
  hasMore: () => boolean
  /** 既有通道是否正在加载中（如滚动哨兵刚触发的续页） */
  isLoadingMore?: () => boolean
  /** 等待既有加载完成（或被 signal 中止） */
  waitForIdle?: () => Promise<void>
  /** 复用既有分页 loadMore 通道加载下一页 */
  loadNextPage: () => Promise<void> | void
  /** 当前已加载条数（用于进度与停滞保护） */
  getLoadedCount?: () => number | undefined
  /** 已知总数（未知/null/<=0 时只显示不定态） */
  getTotalCount?: () => number | null | undefined
  /** 最近一次续载错误文案（非空视为失败） */
  getLoadError?: () => string | undefined
  /** 进度回调（每页前后调用） */
  onProgress?: (progress: ScrollJumpBottomProgress) => void
}

/**
 * 分页/无限滚动列表置底续载循环（纯控制逻辑）：
 * 1. hasMore=true 时逐页复用现有 loadNextPage，直至全部加载完再交由调用方滚底
 * 2. signal 中止（用户手动滚动 / 切 tab / 卸载 / 点置顶）立即退出返回 'aborted'
 * 3. loadNextPage 抛错、getLoadError 非空或已加载条数停滞（防死循环）返回 'failed'
 */
export async function runPaginatedJumpToBottom(
  options: PaginatedJumpToBottomOptions
): Promise<PaginatedJumpToBottomOutcome> {
  let prevLoaded = 0

  const reportProgress = (): void => {
    const progress = formatScrollJumpBottomProgress(
      options.getLoadedCount?.(),
      options.getTotalCount?.(),
      prevLoaded
    )
    if (progress.mode === 'counted') {
      prevLoaded = progress.loaded
    }
    options.onProgress?.(progress)
  }

  while (!options.signal.aborted && options.hasMore()) {
    reportProgress()

    if (options.isLoadingMore?.()) {
      await options.waitForIdle?.()
      if (options.signal.aborted) {
        return 'aborted'
      }
      if (options.getLoadError?.()?.trim()) {
        return 'failed'
      }
      if (!options.hasMore()) {
        break
      }
    }

    const beforeLoaded = options.getLoadedCount?.()
    try {
      await options.loadNextPage()
    } catch {
      return 'failed'
    }

    if (options.signal.aborted) {
      return 'aborted'
    }
    if (options.getLoadError?.()?.trim()) {
      return 'failed'
    }

    if (options.isLoadingMore?.()) {
      await options.waitForIdle?.()
      if (options.signal.aborted) {
        return 'aborted'
      }
      if (options.getLoadError?.()?.trim()) {
        return 'failed'
      }
    }

    if (options.hasMore() && beforeLoaded !== undefined) {
      const afterLoaded = options.getLoadedCount?.()
      if (afterLoaded !== undefined && afterLoaded <= beforeLoaded) {
        return 'failed'
      }
    }
  }

  if (options.signal.aborted) {
    return 'aborted'
  }

  reportProgress()
  return 'completed'
}
