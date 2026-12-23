/**
 * 官网产品页打开：login 走 {@link focusOrOpenTab}（有则聚焦并强制改址，无则新建）。
 * logout：例外——不抢焦点，优先改址任一官网页。
 *
 * 账户管理已迁入扩展 Settings；头像入口不再开官网账户页。
 */

import { focusOrOpenTab, isSameOriginPathTabUrl } from '@/infrastructure/browser/focus-or-open-tab'
import { focusOrOpenSettingsTab } from '@/infrastructure/browser/extension-tab'
import { logger } from '@/infrastructure/logging/logger'

/** 官网登录流共用：login 跳转后仍聚焦同一标签。 */
const WEBSITE_ACCOUNT_AUTH_TAB_SESSION_KEY = 'yiveno.websiteAccountAuthTabId'

/** 从官网环境读取站点根 URL。 */
export function getWebsiteBaseUrl(): string {
  const fromEnv = import.meta.env.VITE_WEBSITE_URL?.trim()
  return fromEnv ? fromEnv.replace(/\/$/, '') : 'https://yiveno.com'
}

/**
 * 官网登录相关页：login（同 origin）。
 * 历史 `/account` / `/auth/from-extension` 已下线，不再当作可复用标签。
 */
export function isWebsiteAccountAuthFlowTabUrl(tabUrl: string, originBase: string): boolean {
  return isSameOriginPathTabUrl(tabUrl, originBase, '/login')
}

/**
 * 打开扩展 Settings 账户分区（取代旧官网账户页 / 反向接通）。
 */
export async function openExtensionAccountSettings(): Promise<void> {
  logger.info('Auth', '打开扩展 Settings 账户分区')
  const ok = await focusOrOpenSettingsTab({ section: 'account' })
  if (!ok) {
    throw new Error('open_settings_account_failed')
  }
}

/**
 * 打开官网登录页：已有 `/login` 标签则激活并**强制重新导航**（SPA 残态不可靠），否则新建。
 * Connect 会带 `connect_extension` + `extension_id`。
 */
export async function openWebsiteLoginPage(url?: string): Promise<void> {
  const target = url ?? `${getWebsiteBaseUrl()}/login`
  const parsed = URL.parse(target)
  if (!parsed) {
    // 非法 URL：交给浏览器（仍走模块 forceNew，避免业务层裸 create）
    await focusOrOpenTab({
      targetUrl: target,
      match: { kind: 'predicate', match: () => false },
      forceNew: true,
      logScope: 'Auth'
    })
    return
  }

  const base = getWebsiteBaseUrl()
  await focusOrOpenTab({
    targetUrl: target,
    match: {
      kind: 'predicate',
      match: tabUrl => isWebsiteAccountAuthFlowTabUrl(tabUrl, base)
    },
    // 复用旧 /login 标签时强制改址，避免 SPA 不刷新导致 Connect 意图丢失
    canKeepExistingUrl: () => false,
    sessionKey: WEBSITE_ACCOUNT_AUTH_TAB_SESSION_KEY,
    logScope: 'Auth'
  })
}

/**
 * 打开官网 `/logout` 清本浏览器官网 session。
 * **仅**删除账号等须连带清官网的路径使用；普通扩展 Sign out **不**调用（退出解耦）。
 */
export async function openWebsiteLogoutFromExtension(): Promise<void> {
  const logoutUrl = new URL('/logout', `${getWebsiteBaseUrl()}/`)
  logoutUrl.searchParams.set('from_extension', '1')
  const target = logoutUrl.toString()
  const base = getWebsiteBaseUrl()

  await focusOrOpenTab({
    targetUrl: target,
    match: {
      kind: 'predicate',
      match: tabUrl => tabUrl === base || tabUrl.startsWith(`${base}/`)
    },
    canKeepExistingUrl: () => false,
    activateOnReuse: false,
    activeOnCreate: false,
    focusWindow: false,
    logScope: 'Auth'
  })
}
