/**
 * 从 navigator 推导设备名与平台。
 * 与扩展 `extension/src/infrastructure/auth/device-label.ts` 映射规则逐字一致。
 * 无法判断时返回空串（调用方不发该字段，由 Worker 兜底）。
 */

/** 生产取自 navigator；测试可注入（platform 须允许空串，勿绑死 DOM 联合字面）。 */
export type DeviceLabelNav = {
  userAgent: string
  platform: string
  userAgentData?: { platform?: string }
}

/** OS：userAgentData → platform → UA 关键词；Chrome OS → ChromeOS。 */
function resolveOs(nav: DeviceLabelNav): string {
  const uaDataPlatform = nav.userAgentData?.platform?.trim()
  if (uaDataPlatform) {
    if (uaDataPlatform === 'Chrome OS') return 'ChromeOS'
    if (
      uaDataPlatform === 'macOS' ||
      uaDataPlatform === 'Windows' ||
      uaDataPlatform === 'Linux' ||
      uaDataPlatform === 'ChromeOS'
    ) {
      return uaDataPlatform
    }
  }

  const plat = nav.platform?.trim() ?? ''
  if (plat === 'MacIntel' || plat.startsWith('Mac')) return 'macOS'
  if (plat === 'Win32' || plat.startsWith('Win')) return 'Windows'
  if (plat === 'Linux' || plat.startsWith('Linux')) return 'Linux'

  const ua = nav.userAgent ?? ''
  if (ua.includes('Mac OS X') || ua.includes('Macintosh')) return 'macOS'
  if (ua.includes('Windows')) return 'Windows'
  if (ua.includes('CrOS')) return 'ChromeOS'
  if (ua.includes('Linux')) return 'Linux'
  return ''
}

/**
 * 浏览器：Edg → Brave → Firefox → OPR → Chrome → Safari（无 Chrome）。
 * Edge/Brave UA 含 Chrome，顺序不可乱。
 */
function resolveBrowser(ua: string): string {
  if (ua.includes('Edg/')) return 'Edge'
  if (ua.includes('Brave')) return 'Brave'
  if (ua.includes('Firefox/')) return 'Firefox'
  if (ua.includes('OPR/')) return 'Opera'
  if (ua.includes('Chrome/')) return 'Chrome'
  if (ua.includes('Safari/') && !ua.includes('Chrome/')) return 'Safari'
  return ''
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
 * 浏览器版本整串「{浏览器} {主版本}」（如 Chrome 131）。
 * 先 {@link resolveBrowser}，再按已判定浏览器取版本 token；判不出 → 空串。
 * Brave 取 Chrome/（Chromium 主版本，非 Brave/ 产品号）。
 */
function resolveBrowserVersion(ua: string): string {
  const browser = resolveBrowser(ua)
  if (!browser) return ''
  let major = ''
  if (browser === 'Edge') major = extractMajorVersion(ua, 'Edg/')
  else if (browser === 'Opera') major = extractMajorVersion(ua, 'OPR/')
  else if (browser === 'Firefox') major = extractMajorVersion(ua, 'Firefox/')
  else if (browser === 'Safari') major = extractMajorVersion(ua, 'Version/')
  else if (browser === 'Chrome') major = extractMajorVersion(ua, 'Chrome/')
  else if (browser === 'Brave') major = extractMajorVersion(ua, 'Chrome/')
  if (!major) return ''
  return `${browser} ${major}`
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
  const ua = resolved.userAgent ?? ''
  const browser = resolveBrowser(ua)
  const browserVersion = resolveBrowserVersion(ua)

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
