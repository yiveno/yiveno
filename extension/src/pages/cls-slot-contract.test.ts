/**
 * CLS 槽位防复发（§5.6 规则 9 / §5.7 + 容器原则）：
 * 1 Side Panel：0 横幅不占高 · 离线槽在线不渲染 · 导出钮常驻 · greeting/empty pending 盒高恒等
 * 3 plan CTA 槽 · 5 Vault error 计数同高（源码契约）。
 * 项 2（账户 settle）见 SettingsSectionPanels.loading-contract.test.ts 挂载探针。
 * 红绿：拿掉 v-if / data-testid / 恒等盒高表达式即红。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

function readSrc(relFromPages: string): string {
  return readFileSync(resolve(import.meta.dirname, relFromPages), 'utf8')
}

describe('CLS 槽 · 1 SidePanel 空槽清理（DEF-12/13/14）', () => {
  it('0 横幅时栈不占高：模板条件挂载 + 无恒在 min-height', () => {
    const vue = readSrc('sidepanel/SidePanel.vue')
    // 红绿：写回恒在栈 / 定高空槽 min-height → 红
    expect(vue).toMatch(
      /v-if="renderedBannerIds\.length\s*>\s*0"[\s\S]*?data-testid="recall-banner-stack"/
    )
    expect(vue).toContain('data-testid="recall-banner-more-slot"')
    expect(vue).toMatch(/v-if="showBannerMoreRow"[\s\S]*?data-testid="recall-banner-more-slot"/)
    // 禁止栈规则块内写回 min-height 锁空（[^}] 限本选择器）
    expect(vue).not.toMatch(/\.recall-banner-stack\s*\{[^}]*min-height\s*:/)
    // 有横幅时仍有上限（按含 CTA 实高预算，禁止写回 42.8 级 caption 单行预算冒充）
    expect(vue).toMatch(/\.recall-banner-stack\s*\{[^}]*max-height:\s*calc\(/)
    expect(vue).toMatch(/--recall-banner-row-height:\s*62px/)
    expect(vue).toMatch(/\.recall-banner-stack__body\s*\{[\s\S]*?overflow:\s*hidden\s+auto/)
  })

  it('离线 composer hint：在线不渲染；dock 初值非 120px 旧空槽预算', () => {
    const vue = readSrc('sidepanel/SidePanel.vue')
    expect(vue).toMatch(
      /v-if="showOfflineBanner"[\s\S]*?data-testid="recall-offline-composer-hint-slot"/
    )
    // 禁止空 p 定高槽（在线占高）
    expect(vue).not.toMatch(/<!-- 离线 composer 提示定高槽：无文案时空槽/)
    expect(vue).not.toMatch(/--recall-dock-clearance:\s*120px/)
    // 在线常态理论总高：与 syncRecallFloatDockClearance 下限对齐
    expect(vue).toMatch(/--recall-dock-clearance:\s*96px/)
  })

  it('导出按钮常驻只切 disabled / aria-pressed，不卸载', () => {
    const panel = readSrc('sidepanel/SidePanel.vue')
    const header = readSrc('../infrastructure/ui/AppPageHeader.vue')
    // Side Panel：入口常驻；可用性与按下态分传
    expect(panel).toMatch(/:show-detail-export="true"/)
    expect(panel).toMatch(/:detail-export-pressed="detailExportMode"/)
    expect(panel).toMatch(/:detail-export-enabled="/)
    // 禁止按 hasRecallResultCards 卸载入口
    expect(panel).not.toMatch(/:show-detail-export="\s*hasRecallResultCards/)
    // AppPageHeader：有 showDetailExport 时按钮常驻；disabled + aria-pressed
    expect(header).toMatch(
      /v-if="showDetailExport"[\s\S]*?:disabled="!detailExportEnabled"[\s\S]*?aria-pressed/
    )
    expect(header).toMatch(/detailExportPressed/)
  })

  it('固定容器 pending/ready：greeting 盒高与 vault unknown 占位表达式恒等', () => {
    const vue = readSrc('sidepanel/SidePanel.vue')
    // greeting-slot 单行定高（text-display × leading-tight = 36.4px）
    const greetingHeight =
      /height:\s*calc\(\s*var\(--text-display\)\s*\*\s*var\(--leading-tight\)\s*\)/
    expect(vue).toMatch(
      new RegExp(String.raw`\.recall-greeting-slot\s*\{[\s\S]*?${greetingHeight.source}`)
    )
    expect(vue).toMatch(
      new RegExp(String.raw`\.recall-greeting\s*\{[\s\S]*?${greetingHeight.source}`)
    )
    expect(vue).toMatch(/\.recall-greeting\s*\{[\s\S]*?white-space:\s*nowrap/)
    expect(vue).toMatch(/\.recall-greeting\s*\{[\s\S]*?text-overflow:\s*ellipsis/)
    // unknown：不渲染欢迎业务文案；同几何 pending 占位
    expect(vue).toMatch(/vaultState === 'unknown'[\s\S]*?recall-empty--vault-pending/)
    expect(vue).not.toMatch(/vaultState === 'unknown'[\s\S]{0,200}popup_welcome_title/)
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
