/**
 * 官网顶栏身份胶囊 Pro 态用的会话缓存。
 * 有缓存时 AuthNav 免打 `/api/website/subscription`；无缓存时由 AuthNav 主动 settle。
 * 按 userId 绑定，避免换账号残留假 Pro。
 * 同页写入通知：浏览器走 window CustomEvent（跨 Astro Vue island）；
 * vitest node 无 window 时走模块内 listener（单测用）。
 */

const NAV_IS_PRO_KEY = 'yiveno_nav_is_pro' as const
const NAV_IS_PRO_USER_KEY = 'yiveno_nav_is_pro_user' as const

/** 同页缓存变更事件名（write / clear）。 */
export const NAV_IS_PRO_CACHE_EVENT = 'yiveno:nav-is-pro-cache' as const

/** 缓存变更详情；`isPro: null` = 已清除。 */
export type NavIsProCacheDetail = {
  isPro: boolean | null
  userId: string | null
}

type NavIsProCacheHandler = (detail: NavIsProCacheDetail) => void

/** node 单测回退：无 window 时同模块订阅。 */
const nodeListeners = new Set<NavIsProCacheHandler>()

function canUseWindowEvents(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.dispatchEvent === 'function' &&
    typeof window.addEventListener === 'function'
  )
}

function emitNavIsProCacheChanged(detail: NavIsProCacheDetail): void {
  if (canUseWindowEvents()) {
    window.dispatchEvent(new CustomEvent(NAV_IS_PRO_CACHE_EVENT, { detail }))
    return
  }
  for (const handler of nodeListeners) {
    handler(detail)
  }
}

/**
 * 读取缓存；无记录或 userId 与写入方不一致 → null。
 * 传入 userId 时校验绑定，防止换账号读到上一账号 Pro。
 */
export function readNavIsProCache(userId?: string | null): boolean | null {
  try {
    if (userId) {
      const cachedUser = sessionStorage.getItem(NAV_IS_PRO_USER_KEY)
      if (cachedUser !== userId) {
        return null
      }
    }
    const v = sessionStorage.getItem(NAV_IS_PRO_KEY)
    if (v === '1') return true
    if (v === '0') return false
  } catch {
    // ignore
  }
  return null
}

/** 账户 / 定价 / AuthNav settle 成功后写入；须带 userId。 */
export function writeNavIsProCache(isPro: boolean, userId?: string | null): void {
  try {
    sessionStorage.setItem(NAV_IS_PRO_KEY, isPro ? '1' : '0')
    if (userId) {
      sessionStorage.setItem(NAV_IS_PRO_USER_KEY, userId)
    }
    let boundUser: string | null = userId ?? null
    if (!boundUser) {
      try {
        boundUser = sessionStorage.getItem(NAV_IS_PRO_USER_KEY)
      } catch {
        boundUser = null
      }
    }
    emitNavIsProCacheChanged({ isPro, userId: boundUser })
  } catch {
    // ignore
  }
}

/** 仅订阅拉取成功时写入；失败时勿写 false，避免假降级顶栏。 */
export function writeNavIsProCacheOnVerified(isPro: boolean, userId?: string | null): void {
  writeNavIsProCache(isPro, userId)
}

/** 退出登录 / 换号前清掉，避免假 Pro 胶囊。 */
export function clearNavIsProCache(): void {
  try {
    sessionStorage.removeItem(NAV_IS_PRO_KEY)
    sessionStorage.removeItem(NAV_IS_PRO_USER_KEY)
    emitNavIsProCacheChanged({ isPro: null, userId: null })
  } catch {
    // ignore
  }
}

/** 订阅同页缓存变更；返回取消函数。 */
export function subscribeNavIsProCacheChanged(handler: NavIsProCacheHandler): () => void {
  if (canUseWindowEvents()) {
    const listener = (event: Event): void => {
      const custom = event as CustomEvent<NavIsProCacheDetail>
      handler(custom.detail)
    }
    window.addEventListener(NAV_IS_PRO_CACHE_EVENT, listener)
    return () => {
      window.removeEventListener(NAV_IS_PRO_CACHE_EVENT, listener)
    }
  }
  nodeListeners.add(handler)
  return () => {
    nodeListeners.delete(handler)
  }
}
