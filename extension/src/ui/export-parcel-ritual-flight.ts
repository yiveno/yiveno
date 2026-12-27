/**
 * 导出包裹 confirm 飞出终点：对准下载图标水平意向，出口在顶边。
 * 按 outer−inner 判侧栏开/关，右内偏双态；endCx 始终 ≤inner−rightInset。
 */

/** 下载图标距浏览器窗口右缘的水平内偏（可调；含垂直标签栏等左偏移余量） */
export const DOWNLOAD_ICON_INSET_FROM_WINDOW_RIGHT_PX = 240

/** 窄窗钳制：终点中心不小于此（避免飞到视口左侧外） */
export const DISPATCH_FLIGHT_MIN_CENTER_X_PX = 20

/**
 * 判侧栏开：outerWidth−innerWidth 大于此值（侧栏+窗框余量；可调）。
 */
export const SIDE_PANEL_OPEN_CHROME_WIDTH_THRESHOLD_PX = 420

/** 侧栏关：终点相对视口右缘内侧留白 → endCx ≤ inner−200 */
export const DISPATCH_FLIGHT_RIGHT_INSET_PANEL_CLOSED_PX = 200

/**
 * 侧栏开：右内偏（可负：略越视口右缘，对准下载图标）→ endCx ≤ inner−(−20)=inner+20
 */
export const DISPATCH_FLIGHT_RIGHT_INSET_PANEL_OPEN_PX = -20

/**
 * 下载图标中心相对视口顶的估算 Y（负=在视口上方工具栏内；可调）。
 */
export const DOWNLOAD_ICON_VIEWPORT_CENTER_Y_PX = -90

/** outer−inner 是否像侧栏已展开 */
export function isSidePanelLikelyOpen(innerWidth: number, outerWidth: number): boolean {
  const inner = Math.max(0, innerWidth)
  const outer = Math.max(inner, outerWidth)
  return outer - inner > SIDE_PANEL_OPEN_CHROME_WIDTH_THRESHOLD_PX
}

/** 按侧栏开/关选取右内偏 */
export function resolveFlightRightInsetPx(innerWidth: number, outerWidth: number): number {
  return isSidePanelLikelyOpen(innerWidth, outerWidth)
    ? DISPATCH_FLIGHT_RIGHT_INSET_PANEL_OPEN_PX
    : DISPATCH_FLIGHT_RIGHT_INSET_PANEL_CLOSED_PX
}

export type DownloadIconViewportXInput = {
  innerWidth: number
  outerWidth: number
  /** 默认 DOWNLOAD_ICON_INSET_FROM_WINDOW_RIGHT_PX */
  insetFromWindowRightPx?: number
  /** 默认 DISPATCH_FLIGHT_MIN_CENTER_X_PX */
  minCenterXPx?: number
  /** 覆盖双态右内偏；默认按侧栏开/关自动选 */
  maxCenterRightInsetPx?: number
}

/**
 * 将「窗口右缘内偏 inset」换算为当前视口 x，再钳制到 [min, inner−rightInset]。
 * 出口在顶边：横向终点不越视口右界；侧栏开用更大 rightInset。
 */
export function resolveDownloadIconViewportX(input: DownloadIconViewportXInput): number {
  const inset = input.insetFromWindowRightPx ?? DOWNLOAD_ICON_INSET_FROM_WINDOW_RIGHT_PX
  const minX = input.minCenterXPx ?? DISPATCH_FLIGHT_MIN_CENTER_X_PX
  const inner = Math.max(0, input.innerWidth)
  const outer = Math.max(inner, input.outerWidth)
  const rightInset = input.maxCenterRightInsetPx ?? resolveFlightRightInsetPx(inner, outer)
  const raw = inner + Math.max(0, outer - inner) - inset
  // 允许负 rightInset（开态略越视口右缘）
  const maxX = Math.max(minX, inner - rightInset)
  return Math.min(maxX, Math.max(minX, raw))
}

export type DispatchFlightEndInput = {
  startCx: number
  startCy: number
  flyerWidth: number
  flyerHeight: number
  innerWidth: number
  outerWidth: number
  endScale: number
  insetFromWindowRightPx?: number
  minCenterXPx?: number
  maxCenterRightInsetPx?: number
}

/**
 * 飞出终点相对位移：X→下载图标水平意向（双态右内偏）；Y→工具栏图标中心。
 */
export function resolveDispatchFlightEndDelta(input: DispatchFlightEndInput): {
  endCx: number
  endCy: number
  endTx: number
  endTy: number
} {
  const endCx = resolveDownloadIconViewportX({
    innerWidth: input.innerWidth,
    outerWidth: input.outerWidth,
    ...optionalXOpts(input)
  })
  const endCy = DOWNLOAD_ICON_VIEWPORT_CENTER_Y_PX
  return {
    endCx,
    endCy,
    endTx: endCx - input.startCx,
    endTy: endCy - input.startCy
  }
}

function optionalXOpts(input: DispatchFlightEndInput): {
  insetFromWindowRightPx?: number
  minCenterXPx?: number
  maxCenterRightInsetPx?: number
} {
  const out: {
    insetFromWindowRightPx?: number
    minCenterXPx?: number
    maxCenterRightInsetPx?: number
  } = {}
  if (input.insetFromWindowRightPx !== undefined) {
    out.insetFromWindowRightPx = input.insetFromWindowRightPx
  }
  if (input.minCenterXPx !== undefined) {
    out.minCenterXPx = input.minCenterXPx
  }
  if (input.maxCenterRightInsetPx !== undefined) {
    out.maxCenterRightInsetPx = input.maxCenterRightInsetPx
  }
  return out
}
