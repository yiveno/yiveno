import { describe, expect, it } from 'vitest'

import { cssRectToDeviceRect } from '@/core/capture/region-geometry'

describe('cssRectToDeviceRect', () => {
  it('DPR 1：viewport 与 bitmap 同尺寸时 1:1', () => {
    expect(
      cssRectToDeviceRect(
        { x: 10, y: 20, width: 100, height: 50 },
        { width: 800, height: 600 },
        { width: 800, height: 600 }
      )
    ).toEqual({ x: 10, y: 20, width: 100, height: 50 })
  })

  it('DPR 2：bitmap 为 viewport 两倍时按比例放大', () => {
    expect(
      cssRectToDeviceRect(
        { x: 10, y: 20, width: 100, height: 50 },
        { width: 800, height: 600 },
        { width: 1600, height: 1200 }
      )
    ).toEqual({ x: 20, y: 40, width: 200, height: 100 })
  })

  it('bitmap 与 viewport 比例不一致（模拟页面缩放）按各自轴比例', () => {
    // 横向 1.5×、纵向 2×：禁止用单一 DPR 直乘
    expect(
      cssRectToDeviceRect(
        { x: 100, y: 50, width: 200, height: 100 },
        { width: 1000, height: 500 },
        { width: 1500, height: 1000 }
      )
    ).toEqual({ x: 150, y: 100, width: 300, height: 200 })
  })

  it('矩形部分出界时 clamp 到 bitmap', () => {
    expect(
      cssRectToDeviceRect(
        { x: -10, y: 550, width: 50, height: 100 },
        { width: 800, height: 600 },
        { width: 800, height: 600 }
      )
    ).toEqual({ x: 0, y: 550, width: 40, height: 50 })
  })

  it('零尺寸矩形返回 null', () => {
    expect(
      cssRectToDeviceRect(
        { x: 10, y: 10, width: 0, height: 20 },
        { width: 800, height: 600 },
        { width: 800, height: 600 }
      )
    ).toBeNull()
  })

  it('完全在 bitmap 外返回 null', () => {
    expect(
      cssRectToDeviceRect(
        { x: 900, y: 10, width: 50, height: 50 },
        { width: 800, height: 600 },
        { width: 800, height: 600 }
      )
    ).toBeNull()
  })
})
