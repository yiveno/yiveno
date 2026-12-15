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

/** 可见性触发全量刷新失败/尝试后的冷却（普通切标签）。 */
export const VISIBILITY_SYNC_RETRY_COOLDOWN_MS = 30_000

/** 允许的时钟超前抖动；超过则视为过期。 */
export const VISIBILITY_CLOCK_SKEW_TOLERANCE_MS = 60_000

/**
 * 普通切标签是否应跳过重复全量刷新（冷却中）。
 * 外跳官网返回意图不受冷却限制。
 */
export function shouldSkipVisibilitySyncRetry(input: {
  awaitingWebsiteReturn: boolean
  lastAttemptAtMs: number | null | undefined
  nowMs?: number
  cooldownMs?: number
}): boolean {
  if (input.awaitingWebsiteReturn) {
    return false
  }
  if (input.lastAttemptAtMs == null || !Number.isFinite(input.lastAttemptAtMs)) {
    return false
  }
  const nowMs = input.nowMs ?? Date.now()
  const cooldownMs = input.cooldownMs ?? VISIBILITY_SYNC_RETRY_COOLDOWN_MS
  return nowMs - input.lastAttemptAtMs < cooldownMs
}

/**
 * 墙钟是否超过软新鲜窗（缺时间戳 → 视为过期）。
 * 未来时间戳超过抖动容限 → 视为过期。
 */
export function isSoftFreshWindowExpired(
  fetchedAtMs: number | null | undefined,
  softFreshMs: number,
  nowMs = Date.now(),
  skewMs = VISIBILITY_CLOCK_SKEW_TOLERANCE_MS
): boolean {
  if (fetchedAtMs == null || !Number.isFinite(fetchedAtMs)) {
    return true
  }
  if (fetchedAtMs - nowMs > skewMs) {
    return true
  }
  return nowMs - fetchedAtMs >= softFreshMs
}
