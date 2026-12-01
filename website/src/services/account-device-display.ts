/**
 * 账户页设备列表：环境徽标 / 当前设备置顶 / 次行与撤销文案拼装（纯函数，便于单测）。
 */

/** 本机开发版扩展 id（chrome://extensions） */
export const ACCOUNT_DEVICE_EXTENSION_ID_DEV = 'npaopcapgknadgooegpkondgfhphkjld' as const
/** Chrome Web Store 正式版扩展 id */
export const ACCOUNT_DEVICE_EXTENSION_ID_PROD = 'iagoaebpfopfhidcimjehlokhoadphcd' as const

export type AccountDeviceEnvKind = 'dev' | 'prod' | 'unknown'

/** 环境徽标种类：空 extensionId → null（不显示）。 */
export function resolveDeviceEnvKind(
  extensionId: string | null | undefined
): AccountDeviceEnvKind | null {
  const id = extensionId?.trim() ?? ''
  if (!id) return null
  if (id === ACCOUNT_DEVICE_EXTENSION_ID_DEV) return 'dev'
  if (id === ACCOUNT_DEVICE_EXTENSION_ID_PROD) return 'prod'
  return 'unknown'
}

/** 未知环境徽标后缀：extensionId 后 4 位。 */
export function deviceEnvUnknownSuffix(extensionId: string): string {
  const id = extensionId.trim()
  return id.slice(-4)
}

/** 短码：deviceId 前 6 位大写（去连字符后亦可；按字面切）。 */
export function formatDeviceShortCode(deviceId: string): string {
  return deviceId.trim().slice(0, 6).toUpperCase()
}

/**
 * 从设备名取浏览器前缀（`Chrome on macOS` → `Chrome`）。
 * 自定义名无 ` on ` 时返回空串。
 */
export function extractBrowserNameFromDeviceName(name: string): string {
  const trimmed = name.trim()
  const sep = ' on '
  const idx = trimmed.indexOf(sep)
  if (idx <= 0) return ''
  return trimmed.slice(0, idx).trim()
}

/**
 * 浏览器主版本展示：有名则「Chrome 131」；无名则「v131」；无版本 → null。
 */
export function formatBrowserVersionPart(
  name: string,
  browserVersion: string | null | undefined
): string | null {
  const version = browserVersion?.trim() ?? ''
  if (!version) return null
  const browserName = extractBrowserNameFromDeviceName(name)
  return browserName ? `${browserName} ${version}` : `v${version}`
}

/** 候选扩展 id：pending / last / 列表中非空 extensionId，去重保序。 */
export function collectCandidateExtensionIds(input: {
  pendingExtensionId?: string | null
  lastConnectedExtensionId?: string | null
  deviceExtensionIds?: Array<string | null | undefined>
}): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  const push = (raw: string | null | undefined) => {
    const id = raw?.trim() ?? ''
    if (!id || seen.has(id)) return
    seen.add(id)
    out.push(id)
  }
  push(input.pendingExtensionId)
  push(input.lastConnectedExtensionId)
  for (const id of input.deviceExtensionIds ?? []) {
    push(id)
  }
  return out
}

/**
 * 当前设备置顶；其余按 lastSeenAt 倒序。
 * currentDeviceId 空或未命中 → 全部按 lastSeenAt 倒序。
 */
export function sortDevicesForAccountDisplay<T extends { deviceId: string; lastSeenAt: string }>(
  devices: readonly T[],
  currentDeviceId: string | null | undefined
): T[] {
  const currentId = currentDeviceId?.trim() || null
  const byLastSeenDesc = (a: T, b: T) => {
    const ta = Date.parse(a.lastSeenAt)
    const tb = Date.parse(b.lastSeenAt)
    const aOk = Number.isFinite(ta)
    const bOk = Number.isFinite(tb)
    if (aOk && bOk) return tb - ta
    if (aOk) return -1
    if (bOk) return 1
    return 0
  }
  const sorted = [...devices].sort(byLastSeenDesc)
  if (!currentId) return sorted
  const current = sorted.filter(d => d.deviceId === currentId)
  const rest = sorted.filter(d => d.deviceId !== currentId)
  return [...current, ...rest]
}

const RELATIVE_MAX_DAYS = 30

/**
 * 相对时间：刚刚 / N 分钟前 / N 小时前 / N 天前；超过 30 天回退绝对时间。
 * @param formatAbsolute 超过阈值时回退（通常为日期+时分）
 */
export function formatDeviceRelativeTime(
  iso: string,
  nowMs: number,
  formatAbsolute: (iso: string) => string,
  copy: {
    justNow: string
    minutesAgo: (n: number) => string
    hoursAgo: (n: number) => string
    daysAgo: (n: number) => string
  }
): string {
  const then = Date.parse(iso)
  if (!Number.isFinite(then)) return formatAbsolute(iso)
  const diffMs = Math.max(0, nowMs - then)
  const minuteMs = 60_000
  const hourMs = 60 * minuteMs
  const dayMs = 24 * hourMs
  if (diffMs < minuteMs) return copy.justNow
  if (diffMs < hourMs) return copy.minutesAgo(Math.floor(diffMs / minuteMs))
  if (diffMs < dayMs) return copy.hoursAgo(Math.floor(diffMs / hourMs))
  const days = Math.floor(diffMs / dayMs)
  if (days <= RELATIVE_MAX_DAYS) return copy.daysAgo(days)
  return formatAbsolute(iso)
}

/** 次行片段（平台 · 版本 · 短码 · 活跃 · 创建）；空片段跳过。 */
export function buildDeviceMetaSegments(input: {
  platform: string
  name: string
  browserVersion?: string | null
  deviceId: string
  lastSeenLabel: string
  createdLabel: string
  lastSeenPrefix: string
  createdPrefix: string
}): string[] {
  const segments: string[] = []
  const platform = input.platform.trim()
  if (platform) segments.push(platform)
  const versionPart = formatBrowserVersionPart(input.name, input.browserVersion)
  if (versionPart) segments.push(versionPart)
  segments.push(`#${formatDeviceShortCode(input.deviceId)}`)
  segments.push(`${input.lastSeenPrefix} ${input.lastSeenLabel}`)
  segments.push(`${input.createdPrefix} ${input.createdLabel}`)
  return segments
}

/** 撤销确认详情文案行：名 · 短码 · 创建时间。 */
export function buildRevokeConfirmSummary(input: {
  name: string
  deviceId: string
  createdLabel: string
}): string {
  const name = input.name.trim() || '—'
  return `${name} · #${formatDeviceShortCode(input.deviceId)} · ${input.createdLabel}`
}
