import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

import {
  CHROME_PROPER_NAME_PATTERN,
  hasGenericChromeBrowserMisuse
} from './chrome-user-copy-policy'
import { zh } from './zh'

const here = dirname(fileURLToPath(import.meta.url))

describe('chrome-user-copy-policy', () => {
  it('专名 / 安装专指命中放行模式', () => {
    expect(CHROME_PROPER_NAME_PATTERN.test('Chrome Web Store')).toBe(true)
    expect(CHROME_PROPER_NAME_PATTERN.test('Chrome 应用商店')).toBe(true)
    expect(CHROME_PROPER_NAME_PATTERN.test('获取 Chrome 版')).toBe(true)
    expect(CHROME_PROPER_NAME_PATTERN.test('Get for Chrome')).toBe(true)
    expect(CHROME_PROPER_NAME_PATTERN.test('Microsoft Edge 与 Google Chrome')).toBe(true)
  })

  it('通用「Yiveno Chrome 扩展」判为误用', () => {
    expect(hasGenericChromeBrowserMisuse('使用 Yiveno Chrome 扩展时')).toBe(true)
    expect(hasGenericChromeBrowserMisuse('use the Yiveno Chrome extension')).toBe(true)
  })

  it('改写后的浏览器口径不误用', () => {
    expect(hasGenericChromeBrowserMisuse('使用 Yiveno 浏览器扩展时')).toBe(false)
    expect(hasGenericChromeBrowserMisuse('use the Yiveno browser extension')).toBe(false)
  })

  it('zh 产品面文案不含通用 Chrome 误用', () => {
    const violations = Object.entries(zh)
      .filter(([, message]) => hasGenericChromeBrowserMisuse(message))
      .map(([key]) => key)
    expect(violations).toEqual([])
  })

  it('隐私政策双语正文不含通用 Chrome 误用', () => {
    const zhProse = readFileSync(join(here, '../components/legal/PrivacyProseZh.astro'), 'utf8')
    const enProse = readFileSync(join(here, '../components/legal/PrivacyProseEn.astro'), 'utf8')
    expect(hasGenericChromeBrowserMisuse(zhProse)).toBe(false)
    expect(hasGenericChromeBrowserMisuse(enProse)).toBe(false)
  })
})
