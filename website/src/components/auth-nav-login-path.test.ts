/**
 * AuthNav：登录壳判定须吃 Astro pathname，避免 SSR 无 window 时恒 false。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('AuthNav 登录壳 pathname 接线', () => {
  it('AuthNav 用 isWebsiteLoginPath + pathname prop', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'AuthNav.vue'), 'utf8')
    expect(source).toContain('isWebsiteLoginPath')
    expect(source).toContain('pathname?: string')
    expect(source).toContain('props.pathname')
    expect(source).not.toMatch(
      /isLoginPage = computed\(\(\) => \{\s*if \(typeof window === 'undefined'\) \{\s*return false/
    )
  })

  it('AppNav / MarketingNav 注入 Astro.url.pathname', () => {
    const appNav = readFileSync(resolve(import.meta.dirname, 'AppNav.astro'), 'utf8')
    const marketingNav = readFileSync(resolve(import.meta.dirname, 'MarketingNav.astro'), 'utf8')
    expect(appNav).toContain('pathname={Astro.url.pathname}')
    expect(marketingNav).toContain('pathname={Astro.url.pathname}')
  })
})
