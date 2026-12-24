/**
 * CLS 槽位防复发（§5.6 规则 9 / §5.7 + 容器原则）：
 * 1 Side Panel：0 横幅不占高 · 离线槽在线不渲染 · 无导出入口 · greeting/empty pending 盒高恒等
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
    // 在线常态理论总高下限 96px；高度改 CSS anchor-size，无 RO
    expect(vue).toMatch(/--recall-dock-clearance:\s*max\(\s*96px/)
    expect(vue).toMatch(/anchor-size\(--recall-float-dock height/)
    expect(vue).toMatch(/anchor-name:\s*--recall-float-dock/)
  })

  it('Side Panel 无结果导出入口（只找不导出）', () => {
    const panel = readSrc('sidepanel/SidePanel.vue')
    const header = readSrc('../ui/AppPageHeader.vue')
    // 禁止顶栏导出 / 底栏导出条 / 多选接线
    expect(panel).not.toMatch(/show-detail-export|DetailExportBar|useDetailExport|detailExportMode/)
    expect(panel).not.toMatch(/detail-export-pressed|enterDetailExportMode/)
    expect(header).not.toMatch(/showDetailExport|detailExportEnabled|detailExportPressed/)
    expect(header).not.toMatch(/detail_export_start|emit\('detailExport'\)/)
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
    // 称呼：无快照才骨架（showPreferredNameSkeleton）；有快照 loading 直出
    expect(vue).toMatch(
      /showPreferredNameSkeleton[\s\S]*?settings-preferred-name-value[\s\S]*?settings-value-slot__line/
    )
    expect(vue).toMatch(/showAccountSnapshotField/)
    expect(vue).toMatch(/showPreferredNameEdit/)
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

describe('CLS 槽 · H18 GS footer 顶距恒等', () => {
  it('footer sticky bottom 定高条 + 内容预留底距；空/满靠 margin-top:auto 恒等', () => {
    const vue = readSrc('getting-started/GettingStarted.vue')
    // 壳：一屏 flex 列，空/短 panel 时 footer 钉视口底
    expect(vue).toMatch(/\.getting-started\s*\{[\s\S]*?min-height:\s*100dvh/)
    expect(vue).toMatch(/\.getting-started\s*\{[\s\S]*?display:\s*flex/)
    expect(vue).toMatch(/\.getting-started\s*\{[\s\S]*?flex-direction:\s*column/)
    // 内容预留底距（长内容与 sticky 条分离；承接原 footer margin-top 视觉缝）
    expect(vue).toMatch(/\.getting-started__layout\s*\{[\s\S]*?padding-bottom:\s*var\(--space-xl\)/)
    // sticky bottom 定高条：space-md + AppButton 40px + space-md
    expect(vue).toMatch(/\.getting-started__footer\s*\{[\s\S]*?position:\s*sticky/)
    expect(vue).toMatch(/\.getting-started__footer\s*\{[\s\S]*?bottom:\s*0/)
    expect(vue).toMatch(
      /\.getting-started__footer\s*\{[\s\S]*?height:\s*calc\(\s*var\(--space-md\)\s*\+\s*40px\s*\+\s*var\(--space-md\)\s*\)/
    )
    // 空/满顶距恒等：自由空间由 margin-top:auto 吸收，禁仅靠 space-xl 流式顶距
    expect(vue).toMatch(/\.getting-started__footer\s*\{[\s\S]*?margin-top:\s*auto/)
    expect(vue).not.toMatch(/\.getting-started__footer\s*\{[^}]*margin-top:\s*var\(--space-xl\)/)
    // continue 定宽 sizer 勿动
    expect(vue).toMatch(/getting-started__continue-sizer/)
    expect(vue).toMatch(/getting-started__continue-inner/)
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

describe('CLS 槽 · Settings DEF-03~09', () => {
  it('DEF-03：本机快照定拓扑；登录行 min-height 对齐 caption×relaxed', () => {
    const page = readSrc('settings/use-settings-page.ts')
    const css = readSrc('settings/settings-panel.css')
    // 红绿：拿掉 hydrateAuthTopologyFromLocalSnapshot → 红
    expect(page).toMatch(/hydrateAuthTopologyFromLocalSnapshot/)
    expect(page).toMatch(/getDeviceSession/)
    expect(css).toMatch(
      /\.settings-sign-in-row\s*\{[^}]*min-height:\s*calc\(\s*\(var\(--text-caption\)\s*\*\s*var\(--leading-relaxed\)\)/
    )
  })

  it('DEF-04：骨架线确定宽度；ready 无显示名走缺省符非骨架', () => {
    const css = readSrc('settings/settings-panel.css')
    const vue = readSrc('settings/SettingsSectionPanels.vue')
    // 百分比 width 在 flex auto 子内会塌成 0；须 px/rem 定宽
    expect(css).toMatch(/\.settings-value-slot__line--mid\s*\{[^}]*min-width:\s*[\d.]+rem/)
    expect(css).not.toMatch(/\.settings-value-slot__line--mid\s*\{[^}]*width:\s*\d+%/)
    // ready 且无 accountDisplayName：缺省符，禁永驻骨架
    expect(vue).toMatch(
      /accountSectionState === 'ready'[\s\S]*?accountDisplayName[\s\S]*?settings-value-empty|settings-value-empty[\s\S]*?accountDisplayName/
    )
    expect(vue).toMatch(/settings-value-empty/)
  })

  it('DEF-05：设备卡同几何容器；骨架线 --short 有定义', () => {
    const vue = readSrc('settings/SettingsSectionPanels.vue')
    const css = readSrc('settings/settings-panel.css')
    expect(vue).toMatch(/settings-devices-body/)
    expect(css).toMatch(/\.settings-devices-body\s*\{[\s\S]*?min-height:\s*calc\(/)
    expect(css).toMatch(/\.settings-value-slot__line--short\s*\{[^}]*min-width:/)
  })

  it('DEF-06：配额 pending 进 quota-meter 同结构；空重置行不挂载', () => {
    const vue = readSrc('settings/SettingsSectionPanels.vue')
    // pending 骨架须在 settings-quota-meter 内（条+主文案同行）
    expect(vue).toMatch(
      /!authStateKnown[\s\S]*?settings-quota-meter[\s\S]*?settings-quota-meter__row/
    )
    // 重置行：有文案或 loading 才挂；禁恒挂空 div
    expect(vue).toMatch(
      /v-if="[^"]*(quotaResetsAtLabel|hostedQuotaState)[^"]*"[\s\S]*?settings-field-row--quota-reset/
    )
  })

  it('DEF-07：同步区无卸载提示卡；Pro 提示走开关 tooltip', () => {
    const vue = readSrc('settings/SettingsSectionPanels.vue')
    const css = readSrc('settings/settings-panel.css')
    expect(vue).not.toMatch(/settings-uninstall-caution/)
    expect(vue).not.toMatch(/settings_uninstall_caution_/)
    expect(css).not.toMatch(/\.settings-uninstall-caution/)
    // Pro 提示迁到开关外包 title；禁再挂卡内第二行状态条
    expect(vue).not.toMatch(/settings-sync-status-line/)
    expect(css).not.toMatch(/\.settings-sync-status-line\s*\{/)
    expect(vue).toMatch(
      /settings-sync-switch-wrap[\s\S]{0,240}showAccountSyncProHint[\s\S]{0,120}settings_sync_pro_required_hint/
    )
  })

  it('DEF-08：快捷键静态行首帧；异步只填键位', () => {
    const page = readSrc('settings/use-settings-page.ts')
    expect(page).toMatch(/STATIC_SETTINGS_COMMAND_NAMES|OPEN_RECALL_ACTION_COMMAND/)
    expect(page).toMatch(/EXTENSION_COMMAND_IDS/)
    // commandRows 不以空 commands 数组为唯一来源
    expect(page).toMatch(
      /STATIC_SETTINGS_COMMAND_NAMES[\s\S]*?commandRows|commandRows[\s\S]*?STATIC_SETTINGS_COMMAND_NAMES|OPEN_RECALL_ACTION_COMMAND[\s\S]*?commandRows/
    )
    // 展示序：voice_recall_open 置末（紧贴语音开关）；不改 EXTENSION_COMMAND_IDS 定义序
    expect(page).toMatch(
      /STATIC_SETTINGS_COMMAND_NAMES\s*=\s*\[[\s\S]*?filter\(id\s*=>\s*id\s*!==\s*'voice_recall_open'\)[\s\S]*?'voice_recall_open'\s*\]/
    )
  })

  it('快捷键区：无行内 unbound/selection hint；无语音 privacy extra-hint', () => {
    const vue = readSrc('settings/SettingsSectionPanels.vue')
    expect(vue).not.toMatch(/settings_command_unbound_hint/)
    expect(vue).not.toMatch(/settings_command_selection_hint/)
    expect(vue).not.toMatch(/settings_voice_recall_privacy/)
    // 语音开关行不再挂 privacy 段（其它分区仍可有 #extra-hint）
    expect(vue).not.toMatch(/settings_voice_recall_open_hint[\s\S]{0,200}#extra-hint/)
  })

  it('快捷键外跳行：无重复 label 空槽；纯 icon open_in_new + aria/title', () => {
    const vue = readSrc('settings/SettingsSectionPanels.vue')
    const css = readSrc('settings/settings-panel.css')
    expect(vue).not.toMatch(/AppFieldRow[^>]*settings_open_shortcuts/)
    expect(vue).toMatch(
      /settings-shortcuts-open-row[\s\S]*?AppIconButton[\s\S]*?settings_open_shortcuts_action[\s\S]*?AppIcon name="open_in_new"/
    )
    expect(vue).not.toMatch(
      /settings-shortcuts-open-row[\s\S]*\{\{\s*t\('settings_open_shortcuts_action'\)\s*\}\}/
    )
    expect(css).toMatch(/\.settings-shortcuts-open-row\s*\{[\s\S]*?justify-content:\s*flex-end/)
  })

  it('DEF-09：personalization 单列节头、固定 textarea、笔记数禁猜 0、状态行流内', () => {
    const vue = readSrc('settings/SettingsPersonalizationPanel.vue')
    // ① 副标题在节头闭合之后单列堆叠（不进双列动作列）
    expect(vue).toMatch(
      /<div class="settings-section-head">\s*<h2[\s\S]*?<\/h2>\s*<\/div>\s*<p[^>]*settings-personalization-intro/
    )
    // ② 禁异步自动撑高
    expect(vue).not.toMatch(/function resizeTextarea/)
    expect(vue).toMatch(/resize="vertical"/)
    // 变量挂 editor 包裹层（避开 AppTextarea inheritAttrs:false + scoped 挂不上）
    expect(vue).toMatch(
      /\.settings-personalization-editor\s*\{[\s\S]*?--app-textarea-field-sizing:\s*fixed/
    )
    expect(vue).toMatch(
      /\.settings-personalization-editor\s*\{[\s\S]*?var\(--text-body\)\s*\*\s*var\(--leading-relaxed\)\s*\*\s*3/
    )
    expect(vue).toMatch(/:rows="3"/)
    // ③ 笔记数 null 槽，禁 loading 猜 0
    expect(vue).toMatch(/noteCount\s*=\s*ref<\s*number\s*\|\s*null\s*>\(\s*null\s*\)/)
    // ④ 状态行流内定高，非 absolute 溢出
    expect(vue).not.toMatch(/\.settings-personalization-status-row\s*\{[^}]*position:\s*absolute/)
    expect(vue).toMatch(/\.settings-personalization-status-row\s*\{[\s\S]*?min-height:\s*calc\(/)
    // ⑤ 底栏同行：左状态 flex:1；右导入 = clipboard_paste 图标 + 短文案 outlined
    expect(vue).toMatch(
      /settings-personalization-footer-row[\s\S]*?settings-personalization-status-row[\s\S]*?settings-personalization-import-btn/
    )
    expect(vue).toMatch(
      /class="settings-personalization-import-btn"[\s\S]*?variant="outlined"[\s\S]*?AppIcon name="clipboard_paste"[\s\S]*?<span>\{\{\s*t\('settings_personalization_import_open'\)\s*\}\}<\/span>/
    )
    expect(vue).toMatch(/\.settings-personalization-status-row\s*\{[\s\S]*?flex:\s*1\s+1\s+0/)
    expect(vue).toMatch(/\.settings-personalization-import-btn\s*\{[\s\S]*?flex:\s*0\s+0\s+auto/)
    // ⑥ 了解异步区：布局提示骨架 / 无提示门控；固定行在异步区之下（禁 facts 到达后无预留插入）
    expect(vue).toMatch(/readUnderstandingLayoutHint\s*\(/)
    expect(vue).toMatch(/understandingShellReady/)
    expect(vue).toMatch(/showUnderstandingSkeleton/)
    expect(vue).toMatch(/settings-personalization-understanding-skeleton-row/)
    expect(vue).toMatch(/aria-hidden="true"/)
    expect(vue).toMatch(
      /settings-personalization-understanding-async[\s\S]*?settings-personalization-understanding-fixed/
    )
    expect(vue).toMatch(/v-if="understandingShellReady"/)
    // 禁止回退为仅整卡 min-height 锁三行冒充异步行预留
    expect(vue).not.toMatch(
      /\.settings-personalization-card--understanding\s*\{[\s\S]*?min-height:\s*calc\(\s*3\s*\*/
    )
    // 真机复测（阿黄）：探针清零后直达刷新 personalization、再从其它 section 切入；
    // settings 文档计分 CLS < 0.01 且无 nav-row source > 0.01；probe-console 自身偏移单记。
  })
})

describe('CLS 槽 · Vault/Detail/GS DEF-19/21/22/24/25', () => {
  it('DEF-19：骨架顶距与就绪态一致；树步长=行高+间距；平铺对齐摘录双行 90', () => {
    const vue = readSrc('vault/VaultResultContent.vue')
    // 红绿：骨架 margin-top space-sm / 树行只用 FOLDER 不加 GAP / 平铺写回 71 → 红
    expect(vue).toMatch(/\.vault-skeleton-list\s*\{[^}]*margin:\s*0\b/)
    expect(vue).not.toMatch(/\.vault-skeleton-list\s*\{[^}]*margin:\s*var\(--space-sm\)/)
    expect(vue).toMatch(/BOOKMARK_VAULT_FOLDER_ROW_HEIGHT\s*\+\s*BOOKMARK_VAULT_ROW_GAP_PX/)
    expect(vue).toMatch(/BOOKMARK_VAULT_ROW_HEIGHT\s*\+\s*BOOKMARK_VAULT_ROW_GAP_PX/)
    expect(vue).toMatch(/EXCERPT_VAULT_TITLED_ROW_HEIGHT/)
    expect(vue).toMatch(/flatSkeletonCardHeightPx/)
    expect(vue).toMatch(/vault-skeleton-card|vault-skeleton-folder-row/)
  })

  it('DEF-21：附注头 min-height 40px；loading 同步渲染禁用编辑钮', () => {
    const vue = readSrc('detail/Detail.vue')
    expect(vue).toMatch(/\.detail-note-head\s*\{[\s\S]*?min-height:\s*40px/)
    // loading 壳内须有禁用编辑钮（与 ready 同几何）
    expect(vue).toMatch(
      /viewState === 'loading'[\s\S]*?detail-note-head[\s\S]*?AppIconButton[\s\S]*?disabled/
    )
  })

  it('DEF-22：URL type 分流；书签骨架镜像；摘录 loading 不挂短正文假壳', () => {
    const vue = readSrc('detail/Detail.vue')
    const href = readSrc('../core/recall/memory-open-href.ts')
    // 红绿：拿掉 type 分流 / 写回 note 48px / 写回摘录 88px 假体 → 红
    expect(vue).toMatch(/readDetailSkeletonKindFromLocation/)
    expect(vue).toMatch(/detailSkeletonKind === 'bookmark'/)
    expect(vue).toMatch(
      /detailSkeletonKind === 'bookmark'[\s\S]*?detail_bookmark_index_only[\s\S]*?detail-note/
    )
    // 摘录：页头占位即可；禁 loading 常驻 Markdown 双钮 + 猜高正文槽
    expect(vue).not.toMatch(/detail-value-slot--body/)
    expect(vue).not.toMatch(/height:\s*88px/)
    expect(vue).not.toMatch(/\.detail-value-slot--note\s*\{[^}]*height:\s*48px/)
    expect(vue).toMatch(
      /\.detail-value-slot--note\s*\{[^}]*min-height:\s*calc\(\s*var\(--text-meta\)\s*\*\s*var\(--leading-relaxed\)\)/
    )
    expect(href).toMatch(/searchParams\.set\(\s*['"]type['"]\s*,\s*['"]excerpt['"]\s*\)/)
  })

  it('DEF-24：骨架 CTA 边距对齐动作区；本机快照定授权拓扑禁猜未授权大卡', () => {
    const vue = readSrc('getting-started/GettingStartedBookmarksPanel.vue')
    expect(vue).toMatch(/hydrateConsentTopologyFromLocalSnapshot/)
    expect(vue).toMatch(/getUserSettings/)
    // loading 授权拓扑：不挂细节列表大卡
    expect(vue).toMatch(/consentTopologyKnown && bookmarkConsent/)
    expect(vue).toMatch(/getting_started_consent_authorized_title/)

    // CTA 槽与 need_consent actions 同 margin-top
    expect(vue).toMatch(
      /\.gs-bookmarks__value-slot--cta\s*\{[\s\S]*?margin-top:\s*var\(--space-2xs\)/
    )
    expect(vue).toMatch(
      /\.gs-bookmarks__consent-actions\s*\{[\s\S]*?margin-top:\s*var\(--space-2xs\)/
    )
  })

  it('DEF-25：摘录 loading 镜像 Passage 字号/导语/选文卡/按钮；样句槽有框体', () => {
    const excerpts = readSrc('getting-started/GettingStartedExcerptsPanel.vue')
    const recall = readSrc('getting-started/GettingStartedRecallPanel.vue')
    const passage = readSrc('getting-started/GettingStartedPassage.vue')
    // Passage 标题 --text-title；loading 不得停在 --text-body
    expect(passage).toMatch(/\.gs-passage__title\s*\{[\s\S]*?font-size:\s*var\(--text-title\)/)
    expect(excerpts).toMatch(
      /inventoryLoadState === 'loading'[\s\S]*?gs-excerpts__pending-title|gs-passage__title/
    )
    expect(excerpts).toMatch(
      /\.gs-excerpts__pending-title\s*\{[\s\S]*?font-size:\s*var\(--text-title\)/
    )
    expect(excerpts).toMatch(
      /gs-excerpts__pending-lead|gs-excerpts__pending-body|gs-excerpts__pending-actions/
    )
    // 样句骨架镜像 oral-row 框体（border + padding）
    expect(recall).toMatch(
      /\.gs-recall__value-slot--oral\s*\{[\s\S]*?border:\s*1px\s+solid|\.gs-recall__oral-slot[\s\S]*?border:\s*1px\s+solid/
    )
  })
})

describe('CLS 槽 · 批5 应修 DEF-01/02/10/11/16/17/18/20/23/27', () => {
  it('DEF-01：身份芯片图标槽恒在 + sizer 锁宽；禁 :has 藏空槽', () => {
    const vue = readSrc('../ui/AppAccountIdentityChip.vue')
    expect(vue).toMatch(/app-account-identity-chip__icon-slot/)
    expect(vue).toMatch(/\.app-account-identity-chip__icon-slot\s*\{[^}]*width:\s*14px/)
    // 定版 v1.87：胶囊缩短 = fit-content + min-width:0（禁 4.25rem 硬锁撑宽）
    expect(vue).toMatch(
      /\.app-account-identity-chip\s*\{[\s\S]*?width:\s*fit-content[\s\S]*?min-width:\s*0/
    )
    expect(vue).not.toMatch(/\.app-account-identity-chip\s*\{[^}]*min-width:\s*4\.25rem/)
    // CLS：独立签空 icon 槽仍占 14px；禁 :has(svg) 藏槽致 Free→PRO 横跳
    expect(vue).not.toMatch(/icon-slot:not\(:has\(svg\)\)/)
    // sizer 参与定宽（独立+embedded）；禁再对非 embedded 藏 sizer
    expect(vue).toMatch(
      /\.app-account-identity-chip__label-stack\s*\{[\s\S]*?min-width:\s*max-content/
    )
    expect(vue).not.toMatch(
      /app-account-identity-chip:not\(\.app-account-identity-chip--embedded\)[\s\S]{0,80}sizer[\s\S]{0,40}display:\s*none/
    )
  })

  it('DEF-02：分区顶错误槽无错误零高；保留 aria-live；无 template v-if=true', () => {
    const vue = readSrc('settings/SettingsSectionPanels.vue')
    const css = readSrc('settings/settings-panel.css')
    expect(vue).not.toContain('v-if="true"')
    expect(vue).toContain('data-testid="settings-section-error-slot"')
    expect(vue).toMatch(
      /settings-section-error-slot[\s\S]*?aria-live="polite"|aria-live="polite"[\s\S]*?settings-section-error-slot/
    )
    // 无错误时槽高度为零：禁止 calc 恒占；须显式 min-height: 0
    expect(css).not.toMatch(/\.settings-section-error-slot\s*\{[^}]*min-height:\s*calc\(/)
    expect(css).toMatch(/\.settings-section-error-slot\s*\{[^}]*min-height:\s*0/)
  })

  it('DEF-10：设置布尔走本机快照首帧定拓扑', () => {
    const page = readSrc('settings/use-settings-page.ts')
    expect(page).toMatch(/hydrateSettingsTogglesFromLocalSnapshot/)
    expect(page).toMatch(/getUserSettings/)
    expect(page).toMatch(/void hydrateSettingsTogglesFromLocalSnapshot\(\)/)
  })

  it('DEF-11：空库提示门控 syncStatusKnown', () => {
    const vue = readSrc('settings/SettingsSectionPanels.vue')
    expect(vue).toMatch(/syncStatusKnown && syncLocalCount === 0/)
    expect(vue).not.toMatch(/v-if="syncLocalCount === 0"/)
  })

  it('DEF-16：review 入口合法容器 + 定高；印象摘要预留行高', () => {
    const panel = readSrc('sidepanel/SidePanel.vue')
    const conv = readSrc('sidepanel/components/RecallConversation.vue')
    expect(panel).toMatch(/<div class="recall-review-entry">/)
    expect(panel).not.toMatch(/<p class="recall-review-entry">/)
    expect(panel).toMatch(/\.recall-review-entry\s*\{[\s\S]*?min-height:\s*32px/)
    expect(conv).toMatch(
      /\.portrait-summary__summary\s*\{[\s\S]*?min-height:\s*calc\(\s*var\(--text-body\)/
    )
  })

  it('DEF-17：悬停预览有图才露内容；无空截图槽占位', () => {
    const vue = readSrc('sidepanel/RecallCardHoverPreview.vue')
    expect(vue).toMatch(/recall-card-hover-preview__shot/)
    expect(vue).toMatch(/aspect-ratio:\s*16\s*\/\s*9/)
    expect(vue).toMatch(/data-shot-ready/)
    // 内容门控：showPreviewContent（ready+有图+popover open）；禁 placement JS 空挂
    expect(vue).toMatch(/v-if="showPreviewContent"/)
    expect(vue).toMatch(/popover="hint"/)
    expect(vue).not.toMatch(/v-if="visible && placement"/)
    // 有图才挂内容 → 槽内 img 恒在；width/height 预留减 CLS
    expect(vue).toMatch(
      /class="recall-card-hover-preview__shot"[\s\S]*?<img[\s\S]*?:src="objectUrl!"/
    )
    expect(vue).toMatch(
      /class="recall-card-hover-preview__shot"[\s\S]*?<img[\s\S]*?width="320"[\s\S]*?height="180"/
    )
    // Vault（CLS 批2）：有 region id 即预留 shot 槽（aspect）；img 仍按 showRegionShot 填充
    const vault = readSrc('vault/VaultItemHoverDetailCard.vue')
    expect(vault).toMatch(/showRegionShotSlot/)
    expect(vault).toMatch(/v-if="showRegionShotSlot"/)
    expect(vault).toMatch(/\.vault-hover-detail__shot\s*\{[\s\S]*?aspect-ratio:\s*16\s*\/\s*9/)
    expect(vault).toMatch(/<img[\s\S]*?v-if="showRegionShot"/)
    expect(vault).toMatch(/v-if="showRegionShot"[\s\S]*?width="320"[\s\S]*?height="180"/)
  })

  it('DEF-18：冷启动门禁进度条下固定两行状态区', () => {
    const vue = readSrc('sidepanel/components/ColdStartGate.vue')
    expect(vue).toContain('data-testid="cold-start-gate-status"')
    expect(vue).toMatch(/\.cold-start-gate__status\s*\{[\s\S]*?min-height:\s*calc\(/)
    // detail 恒在（空串占位），禁 v-if="detailLine" 增删推挤
    expect(vue).not.toMatch(/v-if="detailLine"/)
  })

  it('DEF-20：导入横幅槽三态——none 零高、unknown 预留、有横幅定高；树落定前不揭示', () => {
    const vault = readSrc('vault/VaultResultContent.vue')
    const list = readSrc('vault/ExcerptVaultList.vue')
    const view = readSrc('vault/vault-result-view.ts')
    expect(vault).toContain('data-testid="vault-import-banner-slot"')
    expect(vault).toMatch(/:data-banner-kind="result\.importSurface\.banner\.kind"/)
    // none：槽高与 margin-bottom 收敛 0（禁恒占 calc）
    expect(vault).toMatch(
      /\.vault-import-banner-slot\[data-banner-kind=['"]none['"]\]\s*\{[\s\S]*?min-height:\s*0/
    )
    expect(vault).toMatch(
      /\.vault-import-banner-slot\[data-banner-kind=['"]none['"]\]\s*\{[\s\S]*?margin-bottom:\s*0/
    )
    // unknown / progress / failed：预留定高
    expect(vault).toMatch(
      /\.vault-import-banner-slot\[data-banner-kind=['"]unknown['"]\][\s\S]*?min-height:\s*calc\(/
    )
    expect(vault).toMatch(
      /\.vault-import-banner-slot\[data-banner-kind=['"]progress['"]\][\s\S]*?min-height:\s*calc\(/
    )
    expect(vault).toMatch(
      /\.vault-import-banner-slot\[data-banner-kind=['"]failed['"]\][\s\S]*?min-height:\s*calc\(/
    )
    // 零跳位：unknown 不揭示树行
    expect(vault).toMatch(/v-show="treeRowsRevealable"/)
    expect(vault).toMatch(/isBookmarkTreeRowsRevealable/)
    expect(view).toMatch(/kind: 'unknown'/)
    expect(view).toMatch(/isBookmarkTreeRowsRevealable/)
    expect(list).toMatch(/\.excerpt-vault-load-more-skel\s*\{[^}]*margin:\s*0/)
    expect(list).not.toMatch(/\.excerpt-vault-load-more-skel\s*\{[^}]*margin:\s*var\(--space-sm\)/)
  })

  it('DEF-23：摘录页头二级行 loading/ready 同几何；书签仍 meta-stack', () => {
    const vue = readSrc('detail/Detail.vue')
    // 摘录改版：大标题+二级行在页头；loading 用 detail-header-meta--slot
    expect(vue).toMatch(/showExcerptPageHeader/)
    expect(vue).toMatch(/detail-header-meta--slot/)
    expect(vue).toMatch(
      /\.detail-header-meta\s*\{[\s\S]*?min-height:\s*calc\(\s*var\(--text-meta\)/
    )
    // 书签：loading/ready 仍 detail-meta-stack（未迁页头）
    expect(vue).toMatch(
      /detailSkeletonKind === 'bookmark'[\s\S]*?detail-meta-stack[\s\S]*?detail-page-row[\s\S]*?detail-meta/
    )
    expect(vue).toMatch(
      /viewState === 'ready' && bookmark[\s\S]*?detail-meta-stack[\s\S]*?detail-page-row/
    )
    expect(vue).toMatch(/\.detail-page-row\s*\{[\s\S]*?min-height:\s*calc\(/)
  })

  it('DEF-27：Review loading 镜像多节；框选空文本定高', () => {
    const review = readSrc('review/ReviewPage.vue')
    const css = readSrc('../content/selection-toolbar/selection-toolbar-component.css')
    expect(review).toMatch(
      /loadState === 'loading'[\s\S]*?review_section_today_title[\s\S]*?review_section_groups_title[\s\S]*?review_section_featured_title/
    )
    expect(css).toMatch(/\.region-confirm-empty\s*\{[\s\S]*?min-height:\s*calc\(/)
    // B8：更高选择器压过 .is-hidden，禁 !important
    expect(css).toMatch(/\.region-confirm-empty\.is-hidden\s*\{[\s\S]*?display:\s*block\s*;/)
    expect(css).not.toMatch(/\.region-confirm-empty\.is-hidden\s*\{[\s\S]*?!important/)
  })

  it('DEF-28 / H22 / 五轮+六轮：三槽门+邻域同门；chrome-reserve 共用后释放；禁 turn cv', () => {
    const conv = readSrc('sidepanel/components/RecallConversation.vue')
    const sidePanel = readSrc('sidepanel/SidePanel.vue')
    // H22 残余：挂载门含 saneFusionPending / sanePlaceholderCount；禁仅 hasAssistantResultCards
    expect(conv).toMatch(
      /function shouldMountAfterCardsChrome\(turn: AssistantTurn\): boolean \{[\s\S]*?saneFusionPending/
    )
    expect(conv).toMatch(
      /function shouldMountAfterCardsChrome\(turn: AssistantTurn\): boolean \{[\s\S]*?sanePlaceholderCount/
    )
    expect(conv).not.toMatch(
      /function shouldMountAfterCardsChrome\(turn: AssistantTurn\): boolean \{\s*return hasAssistantResultCards\(turn\)\s*\}/
    )
    expect(conv).not.toMatch(/shouldMountAfterCardsChrome[\s\S]{0,160}!turn\.saneFusionPending/)
    // 五轮①：pending 不走 4.5rem×5；candidatesReserveCount 冻结 pageSize；chrome-reserve 共用
    expect(conv).toMatch(/function candidatesReserveCount\(turn: AssistantTurn\): number/)
    expect(conv).toMatch(/Math\.max\(filled,\s*RECALL_RESULT_PAGE_SIZE\)/)
    expect(conv).toMatch(
      /function usesSaneCandidateGeometryLock\(turn: AssistantTurn\): boolean \{[\s\S]*?saneFusionPending[\s\S]*?return false/
    )
    expect(conv).not.toMatch(
      /\.assistant-turn-candidates--sane-geometry\s*\{[\s\S]*?height:\s*calc\(\s*4\.5rem\s*\*\s*5/
    )
    expect(conv).not.toMatch(
      /\.assistant-turn-candidates--sane-geometry-floor\s*\{[\s\S]*?min-height:\s*calc\(\s*4\.5rem\s*\*\s*5/
    )
    expect(conv).toMatch(/usesSaneCandidateGeometryFloor/)
    expect(conv).toMatch(/assistant-turn-candidates--sane-screening/)
    expect(conv).toMatch(
      /\.assistant-turn-candidates--sane-screening\s*>\s*li[\s\S]*?max-height:\s*4\.5rem/
    )
    // 五轮②：邻域与三槽同门
    expect(conv).toMatch(
      /v-if="shouldMountAfterCardsChrome\(turn\)"[\s\S]*?data-recall-neighborhood-anchor/
    )
    expect(conv).not.toMatch(
      /v-if="hasAssistantResultCards\(turn\)"[\s\S]*?data-recall-neighborhood-anchor/
    )
    // 回合级：理解行（chip+计数）min-height 同帧；禁旧单行 caption 锁高 / contain:size 裁 chip
    expect(conv).toMatch(/data-testid="assistant-turn-leading"/)
    const leadingRule = conv.match(/\.assistant-turn-leading\s*\{[^}]*\}/)?.[0]
    expect(leadingRule).toBeTruthy()
    expect(leadingRule).toMatch(
      /min-height:\s*calc\(\s*var\(--echo-chip-row\)\s*\+\s*var\(--space-2xs\)\s*\+\s*var\(--echo-count-row\)\s*\)/
    )
    expect(leadingRule).not.toMatch(/contain:\s*size/)
    expect(conv).not.toMatch(/\.conversation-turn\s*\{[\s\S]*?content-visibility:\s*auto/)
    expect(conv).not.toMatch(/contain-intrinsic-size:\s*auto\s+120px/)
    expect(conv).not.toMatch(
      /\.conversation-turn--assistant:has\(\[data-recall-neighborhood-anchor\]\)\s*\{[\s\S]*?content-visibility/
    )
    // 六轮③：.recall-body 规则体禁属性行 overflow-anchor:none（注释可提，禁整树 none）
    {
      const bodyBlock = sidePanel.match(/\.recall-body\s*\{[\s\S]*?\n\}/)?.[0]
      expect(bodyBlock).toBeTruthy()
      expect(bodyBlock).not.toMatch(/^\s*overflow-anchor:\s*none\s*;/m)
    }
    // 四轮/五轮：chrome-reserve = height 定高 + 残差 token（禁仅 min-height / 禁 9rem 盲预算）
    expect(conv).toMatch(/usesCandidatesChromeReserve/)
    expect(conv).toMatch(/assistant-turn-candidates--chrome-reserve/)
    expect(conv).toMatch(
      /--recall-candidate-slot-top:\s*calc\([\s\S]*?var\(--text-body\)\s*\*\s*var\(--leading-relaxed\)\s*\*\s*4/
    )
    expect(conv).toMatch(
      /--recall-candidate-slot-compact:\s*calc\([\s\S]*?var\(--text-meta\)\s*\*\s*var\(--leading-relaxed\)\s*\*\s*2/
    )
    expect(conv).toMatch(/--recall-candidate-residual-note-top/)
    expect(conv).toMatch(/--recall-candidate-residual-open-source/)
    expect(conv).toMatch(/data-cls-chrome-reserve/)
    // 六轮 / card-gap：仅 SANE pending/retain 定高；直达 ready 不挂；settled 释放
    expect(conv).toMatch(/CHROME_RESERVE_RELEASE_MS\s*=\s*64/)
    expect(conv).toMatch(/function scheduleChromeReserveRelease\(turn: AssistantTurn\)/)
    expect(conv).toMatch(/chromeReserveReleasedIds/)
    expect(conv).toMatch(
      /function usesCandidatesChromeReserve\(turn: AssistantTurn\): boolean \{[\s\S]*?saneFusionPending \|\| turn\.saneGeometryRetain/
    )
    expect(conv).toMatch(/data-cls-chrome-anchor/)
    expect(conv).toMatch(/\.assistant-turn-candidates\s*\{[\s\S]*?align-content:\s*start/)
    {
      const reserveBlock = conv.match(
        /\.assistant-turn-candidates--chrome-reserve\s*\{[\s\S]*?\n\}/
      )?.[0]
      expect(reserveBlock).toBeTruthy()
      expect(reserveBlock).toMatch(/\bheight:\s*calc\(/)
      expect(reserveBlock).toMatch(/overflow:\s*hidden/)
      expect(reserveBlock).toMatch(/align-content:\s*start/)
      expect(reserveBlock).toMatch(/overflow-anchor:\s*none/)
      expect(reserveBlock).not.toMatch(/^\s*min-height:\s*calc\(/m)
    }
    expect(conv).toMatch(/\.assistant-turn-show-more\s*\{[\s\S]*?overflow-anchor:\s*auto/)
    expect(conv).toMatch(/\.assistant-turn-copy--after-cards\s*\{[\s\S]*?overflow-anchor:\s*auto/)
    expect(conv).toMatch(/\.assistant-turn-quick-feedback\s*\{[\s\S]*?overflow-anchor:\s*auto/)
    expect(conv).not.toMatch(/--recall-candidate-slot-top,\s*9rem/)
    expect(conv).not.toMatch(/--recall-candidate-slot-compact,\s*5\.25rem/)
    expect(conv).toMatch(/--recall-candidates-n/)
    expect(conv).toMatch(
      /v-if="shouldMountAfterCardsChrome\(turn\)"[\s\S]*?data-testid="assistant-turn-after-cards"/
    )
    expect(conv).toMatch(
      /v-if="shouldMountAfterCardsChrome\(turn\)"[\s\S]*?data-testid="assistant-turn-quick-feedback"/
    )
    expect(conv).toMatch(
      /v-if="shouldMountAfterCardsChrome\(turn\)"[\s\S]*?data-testid="assistant-turn-show-more"/
    )
    // show-more：禁仅靠 canShowMore 晚挂（无定高槽）
    expect(conv).not.toMatch(
      /v-if="canShowMore\(turn\)\s*\|\|\s*visibleCapNoteLabel\(turn\)"[\s\S]*?assistant-turn-show-more/
    )
    // pending / ready 同表达式盒高（只填充不撑高）；min/max + contain 防 grid 内容撑行
    expect(conv).toMatch(
      /\.assistant-turn-show-more\s*\{[\s\S]*?height:\s*calc\(\s*var\(--space-2xs\)\s*\+\s*var\(--space-xl\)\s*\+\s*var\(--space-2xs\)\s*\)/
    )
    expect(conv).toMatch(/\.assistant-turn-show-more\s*\{[\s\S]*?min-height:\s*calc/)
    expect(conv).toMatch(/\.assistant-turn-show-more\s*\{[\s\S]*?max-height:\s*calc/)
    expect(conv).toMatch(/\.assistant-turn-show-more\s*\{[\s\S]*?box-sizing:\s*border-box/)
    expect(conv).toMatch(/\.assistant-turn-show-more\s*\{[\s\S]*?contain:\s*size\s+layout/)
    expect(conv).toMatch(/\.assistant-turn-show-more\s*\{[\s\S]*?flex-wrap:\s*nowrap/)
    expect(conv).not.toMatch(
      /\.assistant-turn-show-more\s*\{[^}]*36px|\.assistant-turn-show-more\s*\{[^}]*32px/
    )
    expect(conv).toMatch(
      /\.assistant-turn-copy--after-cards\s*\{[\s\S]*?height:\s*calc\(\s*var\(--text-meta\)\s*\*\s*var\(--leading-relaxed\)\s*\*\s*2\s*\)/
    )
    expect(conv).toMatch(/\.assistant-turn-copy--after-cards\s*\{[\s\S]*?min-height:\s*calc/)
    expect(conv).toMatch(/\.assistant-turn-copy--after-cards\s*\{[\s\S]*?max-height:\s*calc/)
    expect(conv).toMatch(/\.assistant-turn-copy--after-cards\s*\{[\s\S]*?contain:\s*size\s+layout/)
    expect(conv).toMatch(/\.assistant-turn-copy--after-cards\s*\{[\s\S]*?white-space:\s*normal/)
    expect(conv).toMatch(/\.assistant-turn-copy--after-cards\s*\{[\s\S]*?line-clamp:\s*2/)
    expect(conv).toMatch(
      /\.assistant-turn-quick-feedback\s*\{[\s\S]*?height:\s*calc\(\s*var\(--space-xl\)\s*\+\s*var\(--space-2xs\)\s*\)/
    )
    expect(conv).toMatch(/\.assistant-turn-quick-feedback\s*\{[\s\S]*?min-height:\s*calc/)
    expect(conv).toMatch(/\.assistant-turn-quick-feedback\s*\{[\s\S]*?max-height:\s*calc/)
    expect(conv).toMatch(/\.assistant-turn-quick-feedback\s*\{[\s\S]*?box-sizing:\s*border-box/)
    expect(conv).toMatch(/\.assistant-turn-quick-feedback\s*\{[\s\S]*?contain:\s*size\s+layout/)
    expect(conv).toMatch(/\.assistant-turn-quick-feedback\s*\{[\s\S]*?flex-wrap:\s*nowrap/)
    expect(conv).not.toMatch(/\.assistant-turn-quick-feedback\s*\{[^}]*32px/)
    expect(conv).not.toMatch(/\.assistant-turn-pill\s*\{[^}]*min-height:\s*32px/)
  })

  it('H21：Side Panel 会话标题槽恒在；禁 v-else-if 晚挂推顶栏高；with-session 禁 wrap 跳第二行', () => {
    const header = readSrc('../ui/AppPageHeader.vue')
    // 无品牌时会话槽恒挂（空/满同几何）；禁仅 showSessionTitle 才挂导致晚插
    expect(header).toMatch(/v-if="!showBrand"[\s\S]*?data-testid="app-page-header-session-slot"/)
    expect(header).not.toMatch(
      /v-else-if="showSessionTitle"[\s\S]*?class="app-page-header__session"/
    )
    // 窄栏换行会把顶栏从单行跃到双行（整壳顶距 CLS）；Side Panel 会话态 nowrap + 标题省略
    expect(header).toMatch(/\.app-page-header--with-session\s*\{[\s\S]*?flex-wrap:\s*nowrap/)
    expect(header).not.toMatch(/\.app-page-header--with-session\s*\{[^}]*flex-wrap:\s*wrap/)
  })
})

describe('CLS 槽 · probe-console 异步 hint/list 定高（DEV）', () => {
  it('pc-hint/estimate 单行底高 + 五槽 height/min/max + contain；各段同槽挂载', () => {
    // 路径：pages → extension/src → repo → packages/yiveno-probe
    const vue = readFileSync(
      resolve(import.meta.dirname, '../../../packages/yiveno-probe/src/console/ProbeConsole.vue'),
      'utf8'
    )
    // 红绿：拿掉 hint/estimate min-height、contain:size、任一段定高或槽包装 → 红
    expect(vue).toMatch(/\.pc-hint\s*\{[^}]*min-height:\s*calc\(\s*12px\s*\*\s*1\.4\s*\)/)
    expect(vue).toMatch(/\.pc-estimate\s*\{[^}]*min-height:\s*calc\(\s*12px\s*\*\s*1\.4\s*\)/)
    expect(vue).toMatch(/\.pc-async-slot\s*\{[^}]*contain:\s*size\s+layout/)
    // 各段：height + min-height + max-height 同值（禁仅 height 被内容最小贡献撑开）
    expect(vue).toMatch(
      /\.pc-async-slot--history\s*\{[^}]*height:\s*calc\([^}]*min-height:\s*calc\([^}]*max-height:\s*calc\(/
    )
    expect(vue).toMatch(
      /\.pc-async-slot--cls\s*\{[^}]*height:\s*calc\([^}]*min-height:\s*calc\([^}]*max-height:\s*calc\(/
    )
    expect(vue).toMatch(
      /\.pc-async-slot--warn-log\s*\{[^}]*height:\s*320px[^}]*min-height:\s*320px[^}]*max-height:\s*320px/
    )
    expect(vue).toMatch(
      /\.pc-async-slot--bridge\s*\{[^}]*height:\s*calc\([^}]*min-height:\s*calc\([^}]*max-height:\s*calc\(/
    )
    expect(vue).toMatch(
      /\.pc-async-slot--semantic-root\s*\{[^}]*height:\s*calc\([^}]*min-height:\s*calc\([^}]*max-height:\s*calc\(/
    )
    // 同槽挂载：历史 / CLS / warn / bridge / 语义根因
    expect(vue).toMatch(
      /class="pc-async-slot pc-async-slot--history"[\s\S]*?runHistory[\s\S]*?class="pc-hint"/
    )
    expect(vue).toMatch(
      /class="pc-async-slot pc-async-slot--cls"[\s\S]*?clsProbeRecent[\s\S]*?class="pc-hint"/
    )
    expect(vue).toMatch(
      /class="pc-async-slot pc-async-slot--warn-log"[\s\S]*?warnErrorLogNewestFirst[\s\S]*?class="pc-hint"/
    )
    expect(vue).toMatch(
      /class="pc-async-slot pc-async-slot--bridge"[\s\S]*?bridgeCorrState[\s\S]*?class="pc-hint"/
    )
    expect(vue).toMatch(
      /class="pc-async-slot pc-async-slot--semantic-root"[\s\S]*?semanticRootMatched[\s\S]*?class="pc-hint"/
    )
    // warn 标题定版：计数不进 h2（禁异步条数折行）
    expect(vue).toMatch(/<h2 id="pc-warn-error-log">扩展 warn\/error 日志<\/h2>/)
    expect(vue).not.toMatch(/<h2 id="pc-warn-error-log">[^<]*warnErrorLogEntries/)
  })
})
