/**
 * AppAccountIdentityChip：三态图标 + 读屏全句；unknown 无图标且 aria-hidden。
 */

import { readFileSync } from 'node:fs'
import { resolve as resolvePath } from 'node:path'

import { createApp, h, nextTick, type App } from 'vue'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import type { AccountIdentityState } from '@/core/identity/account-identity-state'
import { getAppIconNodes, type AppIconName } from '@/ui/icons/icon-paths'

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string) => key
}))

beforeAll(() => {
  vi.stubGlobal('chrome', {
    i18n: {
      getMessage: (key: string) => key,
      getUILanguage: () => 'en'
    }
  })
})

import AppAccountIdentityChip from '@/ui/AppAccountIdentityChip.vue'

type MountResult = {
  app: App
  root: HTMLElement
}

function mountChip(props: {
  state: AccountIdentityState
  variant?: 'pill' | 'tab'
  pending?: boolean
  embedded?: boolean
}): MountResult {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({
    render() {
      return h(AppAccountIdentityChip, props)
    }
  })
  app.mount(root)
  return { app, root }
}

/** 断言 chip 内 AppIcon 渲染的是指定登记名的节点。 */
function expectIconName(chip: Element, name: AppIconName): void {
  const svg = chip.querySelector('svg.app-icon')
  expect(svg).toBeTruthy()
  const expected = getAppIconNodes(name)
  const children = [...svg!.children]
  expect(children).toHaveLength(expected.length)
  for (let i = 0; i < expected.length; i++) {
    const [tag, attrs] = expected[i]!
    const el = children[i]!
    expect(el.tagName.toLowerCase()).toBe(tag)
    for (const [key, value] of Object.entries(attrs)) {
      expect(el.getAttribute(key)).toBe(value)
    }
  }
}

describe('AppAccountIdentityChip 身份签图标与读屏', () => {
  const mounts: MountResult[] = []

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('trial：smartphone 图标 + account_identity_aria_trial', async () => {
    const m = mountChip({ state: 'trial' })
    mounts.push(m)
    await nextTick()

    const chip = m.root.querySelector('.app-account-identity-chip')
    expect(chip).toBeTruthy()
    expect(chip!.getAttribute('role')).toBe('status')
    expect(chip!.getAttribute('aria-label')).toBe('account_identity_aria_trial')
    expect(chip!.getAttribute('aria-hidden')).toBeNull()
    expectIconName(chip!, 'smartphone')
    expect(chip!.textContent?.replace(/\s+/g, ' ').trim()).toContain('account_identity_trial')
  })

  it('free：user 图标 + account_identity_aria_free', async () => {
    const m = mountChip({ state: 'free' })
    mounts.push(m)
    await nextTick()

    const chip = m.root.querySelector('.app-account-identity-chip')
    expect(chip).toBeTruthy()
    expect(chip!.getAttribute('role')).toBe('status')
    expect(chip!.getAttribute('aria-label')).toBe('account_identity_aria_free')
    expectIconName(chip!, 'user')
    expect(chip!.textContent?.replace(/\s+/g, ' ').trim()).toContain(
      'settings_subscription_tier_free'
    )
  })

  it('pro：无功能图标 + account_identity_aria_pro + 炫彩签类；独立 pill 藏空槽左右等距', async () => {
    const m = mountChip({ state: 'pro' })
    mounts.push(m)
    await nextTick()

    const chip = m.root.querySelector('.app-account-identity-chip')
    expect(chip).toBeTruthy()
    expect(chip!.getAttribute('role')).toBe('status')
    expect(chip!.getAttribute('aria-label')).toBe('account_identity_aria_pro')
    expect(chip!.querySelector('svg.app-icon')).toBeNull()
    // DOM 槽仍在（禁 :has 藏槽）；独立 pill 由 --pro CSS 藏空槽
    expect(chip!.querySelector('.app-account-identity-chip__icon-slot')).toBeTruthy()
    expect(chip!.textContent?.replace(/\s+/g, ' ').trim()).toContain(
      'settings_subscription_tier_pro'
    )
    expect(chip!.classList.contains('app-account-identity-chip--pro')).toBe(true)
  })

  it('unknown：无图标、aria-hidden、无 aria-label、无渐变签类；图标槽仍占位', async () => {
    const m = mountChip({ state: 'unknown' })
    mounts.push(m)
    await nextTick()

    const chip = m.root.querySelector('.app-account-identity-chip')
    expect(chip).toBeTruthy()
    expect(chip!.getAttribute('aria-hidden')).toBe('true')
    expect(chip!.getAttribute('aria-label')).toBeNull()
    expect(chip!.getAttribute('role')).toBeNull()
    expect(chip!.querySelector('svg.app-icon')).toBeNull()
    // DEF-01：槽恒在，禁 ready 突插 icon 横跳
    expect(chip!.querySelector('.app-account-identity-chip__icon-slot')).toBeTruthy()
    expect(chip!.textContent?.trim()).toBe('')
    expect(chip!.classList.contains('app-account-identity-chip--pro')).toBe(false)
  })

  it('pending：同几何槽、无档位文案、aria-busy；即便 state=pro 也不上渐变签', async () => {
    const m = mountChip({ state: 'pro', pending: true })
    mounts.push(m)
    await nextTick()

    const chip = m.root.querySelector('.app-account-identity-chip')
    expect(chip).toBeTruthy()
    expect(chip!.classList.contains('app-account-identity-chip--pending')).toBe(true)
    expect(chip!.classList.contains('app-account-identity-chip--pro')).toBe(false)
    expect(chip!.getAttribute('aria-busy')).toBe('true')
    expect(chip!.getAttribute('aria-hidden')).toBe('true')
    expect(chip!.querySelector('.app-account-identity-chip__slot')).toBeTruthy()
    expect(chip!.querySelector('svg.app-icon')).toBeNull()
    expect(chip!.textContent?.trim()).toBe('')
    expect(chip!.textContent).not.toContain('account_identity_trial')
    expect(chip!.textContent).not.toContain('settings_subscription_tier_pro')
  })

  it('四态渐变签：仅 pro 带 --pro 类', async () => {
    for (const state of ['trial', 'free', 'pro', 'unknown'] as const) {
      const m = mountChip({ state })
      mounts.push(m)
      await nextTick()
      const chip = m.root.querySelector('.app-account-identity-chip')
      expect(chip!.classList.contains('app-account-identity-chip--pro')).toBe(state === 'pro')
    }
  })
})

describe('AppAccountIdentityChip 源码契约 · Pro 渐变只消费 token', () => {
  const chipSource = readFileSync(
    resolvePath(import.meta.dirname, 'AppAccountIdentityChip.vue'),
    'utf8'
  )

  it('Pro 签样式引用 --pro-gradient / --pro-on-soft，无硬编码 hex 渐变', () => {
    expect(chipSource).toContain('var(--pro-gradient)')
    expect(chipSource).toContain('var(--pro-on-soft)')
    expect(chipSource).not.toMatch(/background:\s*linear-gradient\([^v]*#[0-9a-fA-F]{3,8}/)
  })

  it('CLS 批2 / chrome：tabular + ::before sizer；pending 仍用 __slot；禁 :has 藏槽', () => {
    expect(chipSource).toContain('font-variant-numeric: tabular-nums')
    expect(chipSource).toContain("content: 'Trial'")
    expect(chipSource).toContain("content: 'PRO'")
    expect(chipSource).toContain('letter-spacing: 0.08em')
    expect(chipSource).toContain("content: '试用'")
    expect(chipSource).toContain('app-account-identity-chip__sizer')
    expect(chipSource).toContain('showLoadingSlot')
    expect(chipSource).toContain('app-account-identity-chip__slot')
    expect(chipSource).toMatch(/min-width:\s*max-content/)
    expect(chipSource).not.toMatch(/icon-slot:not\(:has\(svg\)\)/)
  })

  it('修正十：Pro 大写 + 无云标；embedded 仍挂空 icon 槽', () => {
    expect(chipSource).toContain('text-transform: uppercase')
    expect(chipSource).toContain(
      'app-account-identity-chip--pro.app-account-identity-chip--embedded'
    )
    expect(chipSource).toContain("props.state === 'pro'")
    expect(chipSource).not.toMatch(/case 'pro':\s*return 'cloud'/)
  })

  it('独立 Pro pill：藏空 icon 槽 + 抵消 letter-spacing，左右视觉等距', () => {
    expect(chipSource).toMatch(
      /\.app-account-identity-chip--pro:not\(\.app-account-identity-chip--embedded\)\s*\{[\s\S]*?gap:\s*0/
    )
    expect(chipSource).toMatch(
      /\.app-account-identity-chip--pro:not\(\.app-account-identity-chip--embedded\)\s+\.app-account-identity-chip__icon-slot\s*\{[\s\S]*?display:\s*none/
    )
    expect(chipSource).toMatch(
      /\.app-account-identity-chip--pro:not\(\.app-account-identity-chip--embedded\)\s+\.app-account-identity-chip__label\s*\{[\s\S]*?margin-inline-end:\s*-0\.08em/
    )
  })
})

describe('AppAccountIdentityChip embedded Pro', () => {
  const mounts: MountResult[] = []

  afterEach(() => {
    for (const m of mounts.splice(0)) {
      m.app.unmount()
      m.root.remove()
    }
  })

  it('embedded pro：--pro + 无图标 + 文案；底透明；icon 槽 DOM 在但 CSS 隐藏', async () => {
    const m = mountChip({ state: 'pro', embedded: true })
    mounts.push(m)
    await nextTick()
    const chip = m.root.querySelector('.app-account-identity-chip')
    expect(chip).toBeTruthy()
    expect(chip!.classList.contains('app-account-identity-chip--pro')).toBe(true)
    expect(chip!.classList.contains('app-account-identity-chip--embedded')).toBe(true)
    expect(chip!.querySelector('svg.app-icon')).toBeNull()
    expect(chip!.textContent?.replace(/\s+/g, ' ').trim()).toContain(
      'settings_subscription_tier_pro'
    )
  })
})
