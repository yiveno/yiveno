import { describe, expect, test } from 'vitest'

import { resolveInstallPrimaryI18nKey, resolveInstallSecondaryI18nKey } from './install-cta-i18n'
import { resolvePrimaryInstallCta } from './store-links'

describe('install-cta-i18n', () => {
  test('hero / section 主键随商店与上架态分支（主机无关，主 Chrome）', () => {
    const cn = resolvePrimaryInstallCta('yiveno.cn')
    expect(resolveInstallPrimaryI18nKey(cn, 'hero')).toBe('home.hero.cta.chrome_soon')
    expect(resolveInstallPrimaryI18nKey(cn, 'section')).toBe('home.install.chrome_soon')
    expect(resolveInstallSecondaryI18nKey(cn)).toBe('home.install.edge_secondary_soon')

    const com = resolvePrimaryInstallCta('yiveno.com')
    expect(resolveInstallPrimaryI18nKey(com, 'hero')).toBe('home.hero.cta.chrome_soon')
    expect(resolveInstallSecondaryI18nKey(com)).toBe('home.install.edge_secondary_soon')
  })
})
