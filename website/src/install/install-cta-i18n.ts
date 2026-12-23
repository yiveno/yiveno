/**
 * 安装 CTA 主/副按钮 i18n 键（与 `resolvePrimaryInstallCta` 配套）。
 * Hero 与页底 Install 区块共用商店判定，文案键分轨（hero 更短、带 free 口径）。
 */
import type { WebsiteMessageKey } from '../i18n/en'

import type { PrimaryInstallCta } from './store-links'

export type InstallCtaCopyVariant = 'hero' | 'section'

/** 主按钮文案键（Chrome / Edge × 已上架 / coming soon） */
export function resolveInstallPrimaryI18nKey(
  cta: PrimaryInstallCta,
  variant: InstallCtaCopyVariant
): WebsiteMessageKey {
  const available = Boolean(cta.href)
  if (variant === 'hero') {
    if (cta.store === 'edge') {
      return available ? 'home.hero.cta.edge' : 'home.hero.cta.edge_soon'
    }
    return available ? 'home.hero.cta.chrome' : 'home.hero.cta.chrome_soon'
  }
  if (cta.store === 'edge') {
    return available ? 'home.install.edge' : 'home.install.edge_soon'
  }
  return available ? 'home.install.chrome' : 'home.install.chrome_soon'
}

/** 副按钮文案键（仅页底 Install 双钮区块） */
export function resolveInstallSecondaryI18nKey(cta: PrimaryInstallCta): WebsiteMessageKey {
  const available = Boolean(cta.secondary.href)
  if (cta.secondary.store === 'edge') {
    return available ? 'home.install.edge_secondary' : 'home.install.edge_secondary_soon'
  }
  return available ? 'home.install.cws_secondary' : 'home.install.cws_secondary_soon'
}
