/** 从 Chrome 快捷键页返回后是否应静默刷新命令绑定。 */
export function shouldRefreshExtensionCommandsOnVisibility(input: {
  documentVisible: boolean
  awaitingShortcutsReturn: boolean
}): boolean {
  return input.documentVisible && input.awaitingShortcutsReturn
}

/**
 * 标签重新可见时是否应刷新登录/同步/订阅。
 * 普通切标签零网络；仅过期（鉴权或订阅软窗）或外跳官网返回意图才刷新。
 */
export function shouldRefreshSyncContextOnVisibility(input: {
  documentVisible: boolean
  awaitingWebsiteReturn: boolean
  authOrSubscriptionStale: boolean
}): boolean {
  if (!input.documentVisible) {
    return false
  }
  return input.awaitingWebsiteReturn || input.authOrSubscriptionStale
}

/** 墙钟是否超过软新鲜窗（缺时间戳 → 视为过期）。 */
export function isSoftFreshWindowExpired(
  fetchedAtMs: number | null | undefined,
  softFreshMs: number,
  nowMs = Date.now()
): boolean {
  if (fetchedAtMs == null || !Number.isFinite(fetchedAtMs)) {
    return true
  }
  return nowMs - fetchedAtMs >= softFreshMs
}
