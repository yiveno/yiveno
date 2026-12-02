import {
  getBookmarkVaultRowStride,
  type BookmarkVaultVisibleRow
} from '@/core/memory/bookmark-vault-index'

export interface BookmarkVaultRowMetrics {
  offsets: number[]
  heights: number[]
  totalHeight: number
}

/** 预计算每行 offset（通用 stride 回调），供书签树 / 摘录列表复用。 */
export function buildStrideRowMetrics(
  rowCount: number,
  strideAt: (index: number) => number
): BookmarkVaultRowMetrics {
  const offsets: number[] = [0]
  const heights: number[] = []
  let total = 0
  for (let index = 0; index < rowCount; index += 1) {
    const height = strideAt(index)
    heights.push(height)
    total += height
    offsets.push(total)
  }
  return { offsets, heights, totalHeight: total }
}

/** 预计算每行 offset，供虚拟滚动 O(log n) 定位。 */
export function buildBookmarkVaultRowMetrics(
  rows: readonly BookmarkVaultVisibleRow[]
): BookmarkVaultRowMetrics {
  return buildStrideRowMetrics(rows.length, index => getBookmarkVaultRowStride(rows[index]!))
}

/** 在 offsets 中查找 scrollTop 对应的首行索引。 */
export function findBookmarkVaultRowIndexAtOffset(
  offsets: readonly number[],
  pixel: number
): number {
  if (offsets.length <= 1) {
    return 0
  }
  let low = 0
  let high = offsets.length - 2
  while (low < high) {
    const mid = Math.floor((low + high + 1) / 2)
    const midOffset = offsets[mid]
    if (midOffset === undefined) {
      break
    }
    if (midOffset <= pixel) {
      low = mid
    } else {
      high = mid - 1
    }
  }
  return low
}

export interface BookmarkVaultVisibleSlice {
  start: number
  end: number
  paddingTop: number
  paddingBottom: number
}

/** 根据 scrollTop + viewport 计算应渲染的行区间（含 overscan）。 */
export function resolveBookmarkVaultVisibleSlice(
  metrics: BookmarkVaultRowMetrics,
  rowCount: number,
  scrollTop: number,
  viewportHeight: number,
  overscan = 8
): BookmarkVaultVisibleSlice {
  if (rowCount === 0) {
    return { start: 0, end: 0, paddingTop: 0, paddingBottom: 0 }
  }

  const { offsets, totalHeight } = metrics
  const start = findBookmarkVaultRowIndexAtOffset(offsets, scrollTop)
  let end = start
  const bottom = scrollTop + viewportHeight
  while (end < rowCount && (offsets[end] ?? Number.POSITIVE_INFINITY) < bottom) {
    end += 1
  }

  const sliceStart = Math.max(0, start - overscan)
  const sliceEnd = Math.min(rowCount, end + overscan)
  const paddingTop = offsets[sliceStart] ?? 0
  const paddingBottom = Math.max(0, totalHeight - (offsets[sliceEnd] ?? totalHeight))

  return {
    start: sliceStart,
    end: sliceEnd,
    paddingTop,
    paddingBottom
  }
}
