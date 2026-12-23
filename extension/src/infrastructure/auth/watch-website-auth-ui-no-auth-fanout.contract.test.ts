/**
 * Batch 0A：官网 UI 桥变更不得再扇出 GET_AUTH_STATE（被动接通已退役）。
 * 登录态连续性仍由 watchAuthSessionStorage / handoff 路径负责。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

describe('watchWebsiteAuthUiStorage · 无 GET_AUTH_STATE 扇出', () => {
  it('Settings：回调只刷新 mismatch，不含 fetchAuthState', () => {
    const source = readFileSync(
      resolve(import.meta.dirname, '../../pages/settings/use-settings-page.ts'),
      'utf8'
    )
    const block = source.slice(
      source.indexOf('watchWebsiteAuthUiStorage('),
      source.indexOf('watchWebsiteAuthUiStorage(') + 280
    )
    expect(block).toContain('refreshWebsiteAuthMismatch')
    expect(block).not.toContain('fetchAuthState')
  })

  it('Side Panel：回调只刷新横幅，不含 fetchAuthState', () => {
    const source = readFileSync(
      resolve(import.meta.dirname, '../../pages/sidepanel/SidePanel.vue'),
      'utf8'
    )
    const start = source.indexOf('watchWebsiteAuthUiStorage(')
    expect(start).toBeGreaterThanOrEqual(0)
    const block = source.slice(start, start + 320)
    expect(block).toContain('refreshWebsiteUiDerivedBanners')
    expect(block).not.toContain('fetchAuthState')
  })

  it('会话连续性监听仍在：Settings / Side Panel 保留 watchAuthSessionStorage', () => {
    const settings = readFileSync(
      resolve(import.meta.dirname, '../../pages/settings/use-settings-page.ts'),
      'utf8'
    )
    const sidepanel = readFileSync(
      resolve(import.meta.dirname, '../../pages/sidepanel/SidePanel.vue'),
      'utf8'
    )
    expect(settings).toContain('watchAuthSessionStorage(')
    expect(sidepanel).toContain('watchAuthSessionStorage(')
    // Side Panel：session 变更须走统一重探（身份 + 金库 + 空库分流）
    expect(sidepanel).toContain('scheduleSidePanelAuthSessionReprobe(')
  })
})
