/**
 * 近点摆放：浮层相对某视口坐标点放置（默认鼠标右下角），越界翻角并夹紧。
 * 供 Vault / Side Panel 悬浮层及后续「跟当前指针」交互复用；纯几何无 DOM。
 */

/** 视口 / panel 坐标系下的二维点（通常为 clientX/Y）。 */
export type Point2D = {
  x: number
  y: number
}

/** 浮层相对锚点所在象限（点在浮层的对角外侧）。 */
export type NearPointCorner =
  | 'bottom-right' // 默认：点左上 → 浮层在点右下
  | 'bottom-left' // 点右上 → 浮层在点左下
  | 'top-right' // 点左下 → 浮层在点右上
  | 'top-left' // 点右下 → 浮层在点左上

/** 摆放结果（position: fixed / 相对 bounds 同源坐标系）。 */
export type NearPointPlacement = {
  top: number
  left: number
  width: number
  maxHeight: number
  corner: NearPointCorner
}

/** 夹紧用矩形（viewport 或 panel 的 getBoundingClientRect 形状）。 */
export type NearPointBounds = {
  top: number
  left: number
  right: number
  bottom: number
  width: number
  height: number
}

/** 默认：浮层左上相对点的偏移（右下角观感）。 */
export const PLACE_NEAR_POINT_OFFSET_X_PX = 12
export const PLACE_NEAR_POINT_OFFSET_Y_PX = 16
/** 与 bounds 边缘的最小间距。 */
export const PLACE_NEAR_POINT_EDGE_PADDING_PX = 8

/**
 * 从锚点矩形合成一个「虚拟指针点」（键盘聚焦无鼠标时用）。
 * - center：矩形中心
 * - bottom-start：底边偏左（随后默认右下摆放 ≈ 锚点下方偏左）
 */
export function pointFromAnchorRect(
  anchor: Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom' | 'width' | 'height'>,
  prefer: 'center' | 'bottom-start' = 'bottom-start'
): Point2D {
  if (prefer === 'center') {
    return {
      x: anchor.left + anchor.width / 2,
      y: anchor.top + anchor.height / 2
    }
  }
  return {
    x: anchor.left + Math.min(24, anchor.width * 0.15),
    y: anchor.bottom
  }
}

/**
 * 将固定宽浮层摆在点附近：优先右下，水平/垂直不够则翻到其它角，再夹紧进 bounds。
 */
export function placeNearPoint(input: {
  point: Point2D
  bounds: NearPointBounds
  width?: number
  heightEstimate?: number
  offsetX?: number
  offsetY?: number
  edgePadding?: number
}): NearPointPlacement {
  const pad = input.edgePadding ?? PLACE_NEAR_POINT_EDGE_PADDING_PX
  const offsetX = input.offsetX ?? PLACE_NEAR_POINT_OFFSET_X_PX
  const offsetY = input.offsetY ?? PLACE_NEAR_POINT_OFFSET_Y_PX
  const estimate = input.heightEstimate ?? 280

  const width = Math.min(input.width ?? 360, Math.max(120, input.bounds.width - pad * 2))

  const minLeft = input.bounds.left + pad
  const maxLeft = input.bounds.right - width - pad
  const minTop = input.bounds.top + pad

  const preferRight = input.point.x + offsetX + width <= input.bounds.right - pad
  const preferBelow =
    input.point.y + offsetY + Math.min(estimate, 140) <= input.bounds.bottom - pad ||
    input.bounds.bottom - input.point.y >= input.point.y - input.bounds.top

  const horizontal: 'right' | 'left' = preferRight ? 'right' : 'left'
  const vertical: 'bottom' | 'top' = preferBelow ? 'bottom' : 'top'

  let left: number
  if (horizontal === 'right') {
    left = input.point.x + offsetX
  } else {
    left = input.point.x - offsetX - width
  }

  let top: number
  let corner: NearPointCorner
  if (vertical === 'bottom') {
    top = input.point.y + offsetY
    corner = horizontal === 'right' ? 'bottom-right' : 'bottom-left'
  } else {
    const heightForFlip = Math.min(estimate, Math.max(96, input.point.y - input.bounds.top - pad))
    top = input.point.y - offsetY - heightForFlip
    corner = horizontal === 'right' ? 'top-right' : 'top-left'
  }

  left = Math.min(Math.max(left, minLeft), Math.max(minLeft, maxLeft))
  if (top < minTop) {
    top = minTop
  }

  const maxHeight = Math.max(96, input.bounds.bottom - top - pad)

  return { top, left, width, maxHeight, corner }
}
