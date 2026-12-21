/**
 * 从 navigator 推导设备名与平台（扩展侧 · Chrome/Edge ≥148）。
 * 优先 `navigator.userAgentData`（platform + brands）；官网保留完整 UA 回退见 website。
 * 无法判断时返回空串（调用方不发该字段，由 Worker 兜底）。
 */

/** Chromium UA-CH brand 条目。 */
export type DeviceLabelBrand = { brand: string; version: string }

/** 生产取自 navigator；测试可注入。 */
export type DeviceLabelNav = {
  userAgent?: string
  userAgentData?: {
    platform?: string
    brands?: readonly DeviceLabelBrand[]
  }
}

/** OS：仅 userAgentData.platform（Chrome OS → ChromeOS）。 */
function resolveOs(nav: DeviceLabelNav): string {
  const uaDataPlatform = nav.userAgentData?.platform?.trim()
  if (!uaDataPlatform) {
    return ''
  }
  if (uaDataPlatform === 'Chrome OS') return 'ChromeOS'
  if (
    uaDataPlatform === 'macOS' ||
    uaDataPlatform === 'Windows' ||
    uaDataPlatform === 'Linux' ||
    uaDataPlatform === 'ChromeOS'
  ) {
    return uaDataPlatform
  }
  return ''
}

/**
 * 浏览器：优先 brands（Edg → Brave → Opera → Chrome）；无 brands 时 UA 关键词兜底同序。
 * 扩展下限 Chromium，不解析 Firefox/Safari。
 */
function resolveBrowserAndMajor(nav: DeviceLabelNav): { browser: string; major: string } {
  const brands = nav.userAgentData?.brands
  if (brands && brands.length > 0) {
    const find = (predicate: (brand: string) => boolean): DeviceLabelBrand | undefined =>
      brands.find(entry => predicate(entry.brand))

    const edge = find(b => /edge/i.test(b))
    if (edge) {
      return { browser: 'Edge', major: edge.version.split('.')[0] ?? '' }
    }
    const brave = find(b => /brave/i.test(b))
    if (brave) {
      return { browser: 'Brave', major: brave.version.split('.')[0] ?? '' }
    }
    const opera = find(b => /opera|opr/i.test(b))
    if (opera) {
      return { browser: 'Opera', major: opera.version.split('.')[0] ?? '' }
    }
    const googleChrome = find(b => b === 'Google Chrome')
    if (googleChrome) {
      return { browser: 'Chrome', major: googleChrome.version.split('.')[0] ?? '' }
    }
    const chromium = find(b => b === 'Chromium' || /^chrome$/i.test(b))
    if (chromium) {
      return { browser: 'Chrome', major: chromium.version.split('.')[0] ?? '' }
    }
  }

  const ua = nav.userAgent ?? ''
  if (ua.includes('Edg/')) {
    return { browser: 'Edge', major: extractMajorVersion(ua, 'Edg/') }
  }
  if (ua.includes('Brave')) {
    return { browser: 'Brave', major: extractMajorVersion(ua, 'Chrome/') }
  }
  if (ua.includes('OPR/')) {
    return { browser: 'Opera', major: extractMajorVersion(ua, 'OPR/') }
  }
  if (ua.includes('Chrome/')) {
    return { browser: 'Chrome', major: extractMajorVersion(ua, 'Chrome/') }
  }
  return { browser: '', major: '' }
}

/** 取 token 后连续数字主版本（如 Chrome/131.0.0.0 → 131）。 */
function extractMajorVersion(ua: string, token: string): string {
  const idx = ua.indexOf(token)
  if (idx < 0) return ''
  const rest = ua.slice(idx + token.length)
  const match = /^(\d+)/.exec(rest)
  return match?.[1] ?? ''
}

/**
 * 从 navigator 推导设备名与平台。无法判断时返回空串（调用方不发该字段）。
 * @param nav 仅测试注入；生产不传，用全局 navigator（无则空串）。
 */
export function getDeviceLabelAndPlatform(nav?: DeviceLabelNav): {
  deviceLabel: string
  platform: string
  browserVersion: string
} {
  const resolved: DeviceLabelNav | null =
    nav ?? (typeof navigator !== 'undefined' ? (navigator as DeviceLabelNav) : null)
  if (!resolved) {
    return { deviceLabel: '', platform: '', browserVersion: '' }
  }

  const os = resolveOs(resolved)
  const { browser, major } = resolveBrowserAndMajor(resolved)
  const browserVersion = browser && major ? `${browser} ${major}` : ''

  let deviceLabel = ''
  if (browser && os) {
    deviceLabel = `${browser} on ${os}`
  } else if (browser) {
    deviceLabel = browser
  } else if (os) {
    deviceLabel = os
  }

  return { deviceLabel, platform: os, browserVersion }
}
