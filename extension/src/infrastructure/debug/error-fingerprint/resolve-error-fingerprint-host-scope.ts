/**
 * 扩展页 error-fingerprint 全局捕获的 hostScope：按 pathname 映射真实 surface。
 * 禁止共享引导写死 SidePanel。
 */

/** 探针聚合用 surface 名（可与 LogScope 重合，但不强制闭集）。 */
export type ErrorFingerprintHostScope =
  | 'SidePanel'
  | 'Settings'
  | 'Vault'
  | 'Detail'
  | 'GettingStarted'
  | 'Review'
  | 'DevProbe'
  | 'ExtensionPage'

const PATH_TO_SCOPE: ReadonlyArray<{ suffix: string; scope: ErrorFingerprintHostScope }> = [
  { suffix: '/sidepanel.html', scope: 'SidePanel' },
  { suffix: '/settings.html', scope: 'Settings' },
  { suffix: '/vault.html', scope: 'Vault' },
  { suffix: '/detail.html', scope: 'Detail' },
  { suffix: '/getting-started.html', scope: 'GettingStarted' },
  { suffix: '/review.html', scope: 'Review' },
  { suffix: '/probe-console.html', scope: 'DevProbe' }
]

/**
 * 从 location.pathname（或等价路径）解析 hostScope。
 * 未知扩展页 → ExtensionPage（仍可归因，不冒充 SidePanel）。
 */
export function resolveErrorFingerprintHostScope(pathname: string): ErrorFingerprintHostScope {
  const path = pathname.trim() || '/'
  const lower = path.toLowerCase()
  for (const entry of PATH_TO_SCOPE) {
    if (lower.endsWith(entry.suffix) || lower.includes(`${entry.suffix}?`)) {
      return entry.scope
    }
  }
  // 兼容无前导路径、仅文件名
  const file = lower.split('/').filter(Boolean).pop() ?? ''
  for (const entry of PATH_TO_SCOPE) {
    if (file === entry.suffix.slice(1)) {
      return entry.scope
    }
  }
  return 'ExtensionPage'
}

/** 读当前页 pathname；非浏览器环境回落 ExtensionPage。 */
export function resolveErrorFingerprintHostScopeFromLocation(
  locationLike: Pick<Location, 'pathname'> | undefined = typeof location !== 'undefined'
    ? location
    : undefined
): ErrorFingerprintHostScope {
  if (!locationLike || typeof locationLike.pathname !== 'string') {
    return 'ExtensionPage'
  }
  return resolveErrorFingerprintHostScope(locationLike.pathname)
}
