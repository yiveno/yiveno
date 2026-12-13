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

describe('CLS 槽 · 账户详细信息行高定版', () => {
  it('settings-field-row 有 min-height；骨架线对齐 text-body×leading', () => {
    const css = readSrc('settings/settings-panel.css')
    const vue = readSrc('settings/SettingsSectionPanels.vue')
    // 红绿：拿掉行 min-height / 骨架仍用 text-meta → 红（[^}] 限本规则块，防跨选择器假绿）
    expect(css).toMatch(
      /\.settings-field-row\s*\{[^}]*min-height:\s*calc\(\s*\(var\(--space-sm\)\s*\*\s*2\)/
    )
    expect(css).toMatch(
      /\.settings-value-slot__line\s*\{[^}]*height:\s*calc\(var\(--text-body\)\s*\*\s*var\(--leading-snug\)\)/
    )
    // 称呼 pending 骨架进与 ready 同 40px 容器
    expect(vue).toMatch(
      /accountSectionState !== 'ready'[\s\S]*?settings-preferred-name-value[\s\S]*?settings-value-slot__line/
    )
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

describe('CLS 槽 · GS 书签授权卡无 sync 建议卡', () => {
  it('无独立 sync-suggest section / 建议卡文案；授权态只展示 authorized 文案', () => {
    const vue = readSrc('getting-started/GettingStartedBookmarksPanel.vue')
    // 红绿：若写回 sync 建议卡 → 红
    expect(vue).not.toContain('gs-bookmarks__sync-suggest')
    expect(vue).not.toContain('getting_started_sync_suggest_')
    expect(vue).not.toContain('showSyncSuggestion')
    expect(vue).not.toContain('handleEnableSyncSuggestion')
    expect(vue).toContain('getting_started_consent_authorized_title')
    expect(vue).toContain('chromeBookmarkSyncEnabled')
  })
})
