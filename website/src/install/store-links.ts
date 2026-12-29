/**
 * 扩展商店安装深链。
 * 主 CTA 恒为 Chrome，副链恒为 Edge（与主机名无关）。
 * 空串 = 该店尚未公开上架；UI 须诚实 Coming soon，禁止假装可装。
 * 私测期：US+Canada（excl Quebec）；非中国大陆主路径。
 */
/** Microsoft Edge Add-ons 公开页；上架后填入 Partner Center 商店 URL。 */
export const EDGE_ADDONS_LISTING_URL = '' as string

/** Chrome Web Store 公开页；上架后填入。 */
export const CHROME_WEB_STORE_LISTING_URL = '' as string

export type ExtensionStoreId = 'edge' | 'chrome'

export type PrimaryInstallCta = {
  store: ExtensionStoreId
  /** null = 未上架 */
  href: string | null
  /** 用户可见主按钮文案（en；zh 走 i18n 时另键） */
  labelEn: string
  secondary: {
    store: ExtensionStoreId
    href: string | null
    labelEn: string
  }
}

function listingOrNull(url: string): string | null {
  const trimmed = url.trim()
  return trimmed.length > 0 ? trimmed : null
}

/**
 * 主 CTA → Chrome；副链 → Edge。
 * `hostname` 保留给调用方签名兼容，不再参与路由。
 */
export function resolvePrimaryInstallCta(_hostname: string): PrimaryInstallCta {
  const edgeHref = listingOrNull(EDGE_ADDONS_LISTING_URL)
  const chromeHref = listingOrNull(CHROME_WEB_STORE_LISTING_URL)

  return {
    store: 'chrome',
    href: chromeHref,
    labelEn: 'Get for Chrome',
    secondary: {
      store: 'edge',
      href: edgeHref,
      labelEn: 'Microsoft Edge'
    }
  }
}
