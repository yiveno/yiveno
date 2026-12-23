/**
 * AuthNav 身份胶囊：与扩展 AppPageHeader §6.2.12 同口径（几何 / Pro token / 下拉姓名首行）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const authNavPath = resolve(import.meta.dirname, 'AuthNav.vue')
const source = readFileSync(authNavPath, 'utf8')

describe('AuthNav 身份胶囊合同', () => {
  it('已登录为胶囊触发器 + popover 菜单；姓名在菜单首行', () => {
    expect(source).toContain('auth-nav__capsule')
    expect(source).toContain('popovertarget')
    expect(source).toContain('popover="auto"')
    expect(source).toContain('auth-nav__menu-name')
    expect(source).toMatch(/auth-nav__menu-name[\s\S]*?user\.name/)
    expect(source).toContain('href="/pricing"')
    expect(source).toContain('href="/logout"')
    expect(source).toContain("t('nav.sign_out')")
  })

  it('未登录仍走 /login Sign in；login 壳不展示入口', () => {
    expect(source).toContain('href="/login"')
    expect(source).toContain("t('nav.sign_in')")
    expect(source).toContain('isWebsiteLoginPath')
    expect(source).toContain('!isLoginPage && !user')
  })

  it('几何对齐扩展：高 40、头像 22、左右 space-xs、gap space-2xs、radius-full', () => {
    expect(source).toMatch(/height:\s*40px/)
    expect(source).toMatch(/width:\s*22px/)
    expect(source).toContain('padding: 0 var(--space-xs)')
    expect(source).toContain('gap: var(--space-2xs)')
    expect(source).toContain('border-radius: var(--radius-full)')
  })

  it('Pro 材质只消费共享 token，无组件层硬编码渐变 hex', () => {
    expect(source).toContain('var(--pro-gradient)')
    expect(source).toContain('var(--pro-on-soft)')
    expect(source).toContain('var(--pro-avatar-ring)')
    expect(source).toContain('auth-nav__capsule--pro')
    expect(source).toContain('letter-spacing: 0.08em')
    expect(source).toContain('text-transform: uppercase')
    expect(source).not.toMatch(/linear-gradient\([^)]*#[0-9a-fA-F]{3,8}/)
  })

  it('档位：缓存未写为 pending → settleNavPlan 主动落定；失败/超时 unknown；不猜 Free', () => {
    expect(source).toContain("'pending' | 'free' | 'pro' | 'unknown'")
    expect(source).toContain('auth-nav__tier-slot')
    expect(source).toContain('auth-nav__tier-slot--settled')
    expect(source).toContain('settleNavPlan')
    expect(source).toContain('settlePlanIfNeeded')
    expect(source).toContain('subscribeNavIsProCacheChanged')
    expect(source).toContain("t('pricing.pro.tier')")
    expect(source).toContain("t('pricing.free.tier')")
    expect(source).toContain('readNavIsProCache')
  })
})
