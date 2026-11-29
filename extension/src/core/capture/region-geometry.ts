/**
 * 框选截图几何：CSS viewport 矩形 → 位图像素矩形。
 * 用 bitmap/viewport 比例换算，禁止用 devicePixelRatio 直乘（页面缩放会错位）。
 */

/** CSS 像素矩形（相对 viewport）。 */
export type CssViewportRect = {
  x: number
  y: number
  width: number
  height: number
}

/** Viewport 尺寸（CSS px）。 */
export type CssViewportSize = {
  width: number
  height: number
}

/** 截图位图像素尺寸。 */
export type BitmapPixelSize = {
  width: number
  height: number
}

/** 位图像素矩形（整数；已 clamp）。 */
export type DevicePixelRect = {
  x: number
  y: number
  width: number
  height: number
}

/**
 * 将 CSS viewport 矩形换算为位图裁剪矩形。
 * scaleX = bitmap.width / viewport.width；scaleY 同理。
 * 逐项乘后取整并 clamp 到 bitmap；宽高最小 1；clamp 后宽或高为 0 → null。
 */
export function cssRectToDeviceRect(
  rect: CssViewportRect,
  viewport: CssViewportSize,
  bitmapSize: BitmapPixelSize
): DevicePixelRect | null {
  if (
    viewport.width <= 0 ||
    viewport.height <= 0 ||
    bitmapSize.width <= 0 ||
    bitmapSize.height <= 0
  ) {
    return null
  }
  if (rect.width <= 0 || rect.height <= 0) {
    return null
  }

  const scaleX = bitmapSize.width / viewport.width
  const scaleY = bitmapSize.height / viewport.height

  let x = Math.round(rect.x * scaleX)
  let y = Math.round(rect.y * scaleY)
  let width = Math.round(rect.width * scaleX)
  let height = Math.round(rect.height * scaleY)

  // clamp 到 bitmap 边界
  if (x < 0) {
    width += x
    x = 0
  }
  if (y < 0) {
    height += y
    y = 0
  }
  if (x >= bitmapSize.width || y >= bitmapSize.height) {
    return null
  }
  if (x + width > bitmapSize.width) {
    width = bitmapSize.width - x
  }
  if (y + height > bitmapSize.height) {
    height = bitmapSize.height - y
  }

  if (width <= 0 || height <= 0) {
    return null
  }

  return {
    x,
    y,
    width: Math.max(1, width),
    height: Math.max(1, height)
  }
}
