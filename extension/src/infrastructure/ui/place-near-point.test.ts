import { describe, expect, it } from 'vitest'

import {
  placeNearPoint,
  pointFromAnchorRect,
  PLACE_NEAR_POINT_OFFSET_X_PX,
  PLACE_NEAR_POINT_OFFSET_Y_PX
} from '@/infrastructure/ui/place-near-point'

describe('placeNearPoint', () => {
  const viewport = { top: 0, left: 0, right: 800, bottom: 600, width: 800, height: 600 }

  it('默认摆在点的右下角', () => {
    const placed = placeNearPoint({
      point: { x: 100, y: 80 },
      bounds: viewport,
      width: 360,
      heightEstimate: 200
    })
    expect(placed.corner).toBe('bottom-right')
    expect(placed.left).toBe(100 + PLACE_NEAR_POINT_OFFSET_X_PX)
    expect(placed.top).toBe(80 + PLACE_NEAR_POINT_OFFSET_Y_PX)
    expect(placed.left + placed.width).toBeLessThanOrEqual(800 - 8 + 0.5)
  })

  it('贴右边缘 → 翻到左下', () => {
    const placed = placeNearPoint({
      point: { x: 700, y: 100 },
      bounds: viewport,
      width: 360,
      heightEstimate: 200
    })
    expect(placed.corner).toBe('bottom-left')
    expect(placed.left + placed.width).toBeLessThanOrEqual(800 - 8 + 0.5)
    expect(placed.left).toBeLessThan(700)
  })

  it('贴底边缘 → 翻到右上', () => {
    const placed = placeNearPoint({
      point: { x: 120, y: 560 },
      bounds: viewport,
      width: 360,
      heightEstimate: 240
    })
    expect(placed.corner).toBe('top-right')
    expect(placed.top).toBeLessThan(560)
    expect(placed.top).toBeGreaterThanOrEqual(8)
  })

  it('窄 bounds 内宽度与位置夹紧', () => {
    const panel = { top: 0, left: 0, right: 360, bottom: 800, width: 360, height: 800 }
    const placed = placeNearPoint({
      point: { x: 200, y: 40 },
      bounds: panel,
      width: 320,
      heightEstimate: 200
    })
    expect(placed.width).toBeLessThanOrEqual(panel.width - 16)
    expect(placed.left).toBeGreaterThanOrEqual(panel.left + 8)
    expect(placed.left + placed.width).toBeLessThanOrEqual(panel.right - 8 + 0.5)
  })
})

describe('pointFromAnchorRect', () => {
  it('bottom-start / center 落在矩形内或底边上', () => {
    const anchor = new DOMRect(40, 80, 400, 100)
    const start = pointFromAnchorRect(anchor, 'bottom-start')
    expect(start.y).toBe(180)
    expect(start.x).toBeGreaterThanOrEqual(40)
    expect(start.x).toBeLessThan(40 + 400)

    const center = pointFromAnchorRect(anchor, 'center')
    expect(center.x).toBe(240)
    expect(center.y).toBe(130)
  })
})
