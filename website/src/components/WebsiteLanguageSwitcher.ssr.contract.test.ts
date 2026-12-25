/**
 * F-17：语言切换器 SSR fallback 与 hydration 首帧一致（system/en/fallback）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const vue = readFileSync(resolve(import.meta.dirname, 'WebsiteLanguageSwitcher.vue'), 'utf8')

describe('WebsiteLanguageSwitcher · F-17 SSR/hydration', () => {
  it('首帧 hydrated=false → effective en、anchor=fallback；挂载后再读偏好', () => {
    expect(vue).toMatch(/const hydrated = ref\(false\)/)
    expect(vue).toMatch(/anchorMode = ref<'css' \| 'fallback'>\('fallback'\)/)
    expect(vue).toMatch(/hydrated\.value \? getWebsiteEffectiveUiLocale/)
    expect(vue).toMatch(/: 'en'/)
    expect(vue).toMatch(/:data-anchor="anchorMode"/)
    expect(vue).not.toMatch(/:data-anchor="cssAnchorSupported\(\)/)
    expect(vue).toMatch(/hydrated\.value = true/)
  })
})
