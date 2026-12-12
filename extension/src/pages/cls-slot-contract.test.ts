/**
 * CLS 槽位防复发（§5.6 规则 9 / §5.7）：
 * 1 横幅栈定高 · 3 plan CTA 槽 · 5 Vault error 计数同高（源码契约）。
 * 项 2（账户 settle）见 SettingsSectionPanels.loading-contract.test.ts 挂载探针。
 * 红绿：拿掉 data-testid / min-height / v-else 槽即红。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

function readSrc(relFromPages: string): string {
  return readFileSync(resolve(import.meta.dirname, relFromPages), 'utf8')
}

describe('CLS 槽 · 1 SidePanel 横幅栈定高', () => {
  it('recall-banner-stack 恒在模板，且 CSS min/max-height 同值锁高', () => {
    const vue = readSrc('sidepanel/SidePanel.vue')
    // 红绿探针：缺定高栈类名 → 红
    expect(vue).toContain('data-testid="recall-banner-stack"')
    expect(vue).toContain('class="recall-banner-stack"')
    expect(vue).toContain('data-testid="recall-banner-more-slot"')
    expect(vue).toMatch(
      /\.recall-banner-stack\s*\{[\s\S]*?min-height:\s*calc\([\s\S]*?max-height:\s*calc\(/
    )
    expect(vue).toMatch(/\.recall-banner-stack__body\s*\{[\s\S]*?overflow:\s*hidden\s+auto/)
    expect(vue).toMatch(
      /\.recall-banner-more-slot\s*\{[\s\S]*?min-height:\s*var\(--recall-banner-more-height\)/
    )
  })
})

describe('CLS 槽 · 3 plan_usage CTA 右侧槽', () => {
  it('settings-plan-cta-slot 模板 + CSS min-height 40px', () => {
    const vue = readSrc('settings/SettingsSectionPanels.vue')
    const css = readSrc('settings/settings-panel.css')
    // 红绿探针：缺 CTA 槽 → 红
    expect(vue).toContain('data-testid="settings-plan-cta-slot"')
    expect(vue).toContain('settings-plan-cta-slot')
    expect(css).toMatch(/\.settings-plan-cta-slot\s*\{[\s\S]*?min-height:\s*40px/)
    expect(css).toMatch(/\.settings-plan-hint-slot\s*\{[\s\S]*?min-height:\s*calc\(/)
  })
})

describe('CLS 槽 · 5 Vault error 计数同高', () => {
  it('非 ready 走 vault-asset-total--slot（含 error），不再仅 loading', () => {
    const vue = readSrc('vault/Vault.vue')
    // 红绿探针：若写回 v-else-if="loadState === 'loading'" → 红
    expect(vue).toContain('data-testid="vault-asset-total-slot"')
    expect(vue).toMatch(
      /v-if="showAssetTotal"[\s\S]*?v-else[\s\S]*?vault-asset-total--slot[\s\S]*?vault-asset-total-slot/
    )
    expect(vue).not.toMatch(
      /v-else-if="loadState === 'loading'"[\s\S]{0,120}vault-asset-total--slot/
    )
    expect(vue).toMatch(/\.vault-panel-body\s*\{[\s\S]*?scrollbar-gutter:\s*stable/)
  })
})

describe('CLS 槽 · 批2 GS sync 收入授权态槽', () => {
  it('无独立 sync section；授权槽 min-height + 槽内替换文案', () => {
    const vue = readSrc('getting-started/GettingStartedBookmarksPanel.vue')
    // 红绿：若写回独立 gs-bookmarks__sync-suggest section → 红
    expect(vue).not.toContain('gs-bookmarks__sync-suggest"')
    expect(vue).not.toMatch(/class="gs-bookmarks__sync-suggest"/)
    expect(vue).toContain('gs-bookmarks__consent-copy--authorized-slot')
    expect(vue).toMatch(
      /\.gs-bookmarks__consent-copy--authorized-slot\s*\{[\s\S]*?min-height:\s*9\.5rem/
    )
    expect(vue).toContain('getting_started_sync_suggest_title')
    expect(vue).toContain('gs-bookmarks__sync-suggest-actions')
  })
})
