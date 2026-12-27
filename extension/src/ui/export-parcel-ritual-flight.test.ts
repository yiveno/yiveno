/**
 * 飞出终点双态：outer−inner>420 判侧栏开；右内偏 160/220；endCy=-90。
 */
import { describe, expect, it } from 'vitest'

import {
  DISPATCH_FLIGHT_MIN_CENTER_X_PX,
  DISPATCH_FLIGHT_RIGHT_INSET_PANEL_CLOSED_PX,
  DISPATCH_FLIGHT_RIGHT_INSET_PANEL_OPEN_PX,
  DOWNLOAD_ICON_INSET_FROM_WINDOW_RIGHT_PX,
  DOWNLOAD_ICON_VIEWPORT_CENTER_Y_PX,
  isSidePanelLikelyOpen,
  resolveDispatchFlightEndDelta,
  resolveDownloadIconViewportX,
  resolveFlightRightInsetPx,
  SIDE_PANEL_OPEN_CHROME_WIDTH_THRESHOLD_PX
} from '@/ui/export-parcel-ritual-flight'

describe('侧栏开判定与右内偏双态', () => {
  it('常量：阈值 420；关 160 / 开 220；inset240；Y=-90', () => {
    expect(SIDE_PANEL_OPEN_CHROME_WIDTH_THRESHOLD_PX).toBe(420)
    expect(DISPATCH_FLIGHT_RIGHT_INSET_PANEL_CLOSED_PX).toBe(200)
    expect(DISPATCH_FLIGHT_RIGHT_INSET_PANEL_OPEN_PX).toBe(-20)
    expect(DOWNLOAD_ICON_INSET_FROM_WINDOW_RIGHT_PX).toBe(240)
    expect(DOWNLOAD_ICON_VIEWPORT_CENTER_Y_PX).toBe(-90)
  })

  it('outer−inner>420 → 侧栏开；否则关', () => {
    expect(isSidePanelLikelyOpen(1200, 1220)).toBe(false) // Δ=20
    expect(isSidePanelLikelyOpen(800, 1220)).toBe(false) // Δ=420 不大于
    expect(isSidePanelLikelyOpen(790, 1220)).toBe(true) // Δ=430
    expect(isSidePanelLikelyOpen(800, 1300)).toBe(true) // Δ=500
  })

  it('resolveFlightRightInsetPx 双态取值', () => {
    expect(resolveFlightRightInsetPx(1200, 1220)).toBe(DISPATCH_FLIGHT_RIGHT_INSET_PANEL_CLOSED_PX)
    expect(resolveFlightRightInsetPx(790, 1220)).toBe(DISPATCH_FLIGHT_RIGHT_INSET_PANEL_OPEN_PX)
  })
})

describe('resolveDownloadIconViewportX', () => {
  it('侧栏关：右内偏 200；触钳时终点=inner−200', () => {
    // Δ=100（垂直标签栏级）仍 <420 → 关；raw 会触右上限
    const inner = 1100
    const outer = 1200
    expect(isSidePanelLikelyOpen(inner, outer)).toBe(false)
    const raw = outer - DOWNLOAD_ICON_INSET_FROM_WINDOW_RIGHT_PX // 960
    expect(raw).toBeGreaterThan(inner - 200) // 960 > 900 → 触上限
    const x = resolveDownloadIconViewportX({ innerWidth: inner, outerWidth: outer })
    expect(x).toBe(inner - DISPATCH_FLIGHT_RIGHT_INSET_PANEL_CLOSED_PX)
    expect(x).toBe(900)
  })

  it('侧栏开：右内偏 −20；钳到 inner+20（再右移 40）', () => {
    const outer = 1300
    const openInner = 800 // Δ=500>420
    expect(isSidePanelLikelyOpen(openInner, outer)).toBe(true)
    const openX = resolveDownloadIconViewportX({
      innerWidth: openInner,
      outerWidth: outer
    })
    expect(openX).toBe(openInner - DISPATCH_FLIGHT_RIGHT_INSET_PANEL_OPEN_PX)
    expect(openX).toBe(820)
    expect(openX).toBe(openInner - 20 + 40)
  })

  it('窄窗口终点 x 钳制不越左界', () => {
    const x = resolveDownloadIconViewportX({
      innerWidth: 100,
      outerWidth: 120,
      insetFromWindowRightPx: 240
    })
    expect(x).toBe(DISPATCH_FLIGHT_MIN_CENTER_X_PX)
  })
})

describe('resolveDispatchFlightEndDelta', () => {
  it('endCy 固定 -90', () => {
    const delta = resolveDispatchFlightEndDelta({
      startCx: 400,
      startCy: 500,
      flyerWidth: 200,
      flyerHeight: 160,
      innerWidth: 1200,
      outerWidth: 1220,
      endScale: 0.35
    })
    expect(delta.endCy).toBe(-90)
    expect(delta.endTy).toBeLessThan(0)
  })

  it('侧栏开/关两态：判定与终点右内偏分流；同 endCy', () => {
    const closedOuter = 1220
    const closedInner = 1200 // Δ=20 → 关
    const openOuter = 1300
    const openInner = 800 // Δ=500 → 开
    expect(isSidePanelLikelyOpen(closedInner, closedOuter)).toBe(false)
    expect(isSidePanelLikelyOpen(openInner, openOuter)).toBe(true)

    const closed = resolveDispatchFlightEndDelta({
      startCx: closedInner / 2,
      startCy: 500,
      flyerWidth: 200,
      flyerHeight: 160,
      innerWidth: closedInner,
      outerWidth: closedOuter,
      endScale: 0.35
    })
    const open = resolveDispatchFlightEndDelta({
      startCx: openInner / 2,
      startCy: 500,
      flyerWidth: 200,
      flyerHeight: 160,
      innerWidth: openInner,
      outerWidth: openOuter,
      endScale: 0.35
    })
    expect(closed.endCx).toBeLessThanOrEqual(
      closedInner - DISPATCH_FLIGHT_RIGHT_INSET_PANEL_CLOSED_PX
    )
    expect(open.endCx).toBe(openInner - DISPATCH_FLIGHT_RIGHT_INSET_PANEL_OPEN_PX)
    expect(open.endCx).toBe(openInner + 20)
    // 开态比关态更靠右（右内偏更小，可为负）
    expect(DISPATCH_FLIGHT_RIGHT_INSET_PANEL_OPEN_PX).toBeLessThan(
      DISPATCH_FLIGHT_RIGHT_INSET_PANEL_CLOSED_PX
    )
    expect(closed.endCy).toBe(-90)
    expect(open.endCy).toBe(-90)
  })
})
