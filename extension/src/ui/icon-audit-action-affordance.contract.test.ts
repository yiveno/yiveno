/**
 * Icon 审计落地契约（交互频率 × 共识强度）：
 * 锁死 P0 强猜义/错位立修（2-8 / 2-6 / 2-1..2-5），防止后续改动回退为裸 icon 或错位隐喻。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { SELECTION_TOOLBAR_ACTION_ICONS } from '@/ui/selection-toolbar-chrome'

const EXTENSION_SRC = resolve(import.meta.dirname, '..')

function readExt(relPath: string): string {
  return readFileSync(resolve(EXTENSION_SRC, relPath), 'utf8')
}

describe('Icon 审计 · P0 强猜义立修契约', () => {
  it('2-8：划词浮层「用这段来找」使用 search 图标而非 format_quote', () => {
    expect(SELECTION_TOOLBAR_ACTION_ICONS.find).toBe('search')
  })

  it('2-6：Vault 浏览工具栏「进入批量编辑」纯 icon list_checks（title/aria），不再用 square_pen', () => {
    const vaultVue = readExt('pages/vault/Vault.vue')
    expect(vaultVue).not.toMatch(/vault-batch-enter[\s\S]{0,400}square_pen/)
    expect(vaultVue).toMatch(
      /<AppIconButton[\s\S]{0,360}data-testid="vault-batch-enter"[\s\S]{0,360}<AppIcon name="list_checks"/
    )
    expect(vaultVue).not.toMatch(
      /data-testid="vault-batch-enter"[\s\S]{0,400}t\('vault_batch_enter'\)/
    )
  })

  it('2-7：Vault 浏览工具栏「导入划重点」纯 icon file_input（title/aria），不再用 upload', () => {
    const vaultVue = readExt('pages/vault/Vault.vue')
    expect(vaultVue).not.toMatch(/vault-import-highlights[\s\S]{0,400}name="upload"/)
    expect(vaultVue).toMatch(
      /<AppIconButton[\s\S]{0,360}data-testid="vault-import-highlights"[\s\S]{0,420}<AppIcon name="file_input"/
    )
    expect(vaultVue).not.toMatch(
      /data-testid="vault-import-highlights"[\s\S]{0,400}t\('import_open_short'\)/
    )
  })

  it('2-1 / 2-2 / 2-3：Settings 快捷键外跳、账号退出、设备退出均为 icon + 文案（设备用 logout 非 delete）', () => {
    const settingsVue = readExt('pages/settings/SettingsSectionPanels.vue')
    expect(settingsVue).toMatch(
      /settings-shortcuts-open-row[\s\S]{0,120}<AppButton[\s\S]{0,800}<AppIcon name="open_in_new"[\s\S]{0,240}settings_open_shortcuts_action/
    )
    expect(settingsVue).toMatch(
      /settings-section-head__action-slot[\s\S]{0,240}<AppButton[\s\S]{0,900}class="settings-section-head__action"[\s\S]{0,900}<AppIcon name="logout"[\s\S]{0,240}settings_account_sign_out/
    )
    expect(settingsVue).toMatch(
      /openRevokeDeviceDialog\(device\)[\s\S]{0,180}<AppIcon name="logout"[\s\S]{0,160}settings_account_devices_revoke/
    )
    expect(settingsVue).not.toMatch(
      /openRevokeDeviceDialog\(device\)[\s\S]{0,180}<AppIcon name="delete"/
    )
  })

  it('2-4：Side Panel 登出刷盘失败横幅「导出备份」为 download + 文案且 aria 同口径', () => {
    const bannerVue = readExt('pages/sidepanel/components/SidePanelBannerStack.vue')
    expect(bannerVue).toMatch(
      /<AppButton[\s\S]{0,520}class="recall-website-connect-cta"[\s\S]{0,520}<AppIcon name="download"[\s\S]{0,240}sidepanel_sign_out_remap_export/
    )
  })

  it('2-5：Settings 偏好文本域 AI「优化表达」为纯 sparkles/loader_circle icon + title/aria', () => {
    const persVue = readExt('pages/settings/SettingsPersonalizationPanel.vue')
    expect(persVue).toMatch(
      /<AppIconButton[\s\S]{0,420}class="settings-personalization-ai-btn"[\s\S]{0,360}:title="optimizeButtonTitle"[\s\S]{0,120}:aria-label="optimizeButtonTitle"[\s\S]{0,200}<AppIcon :name="aiActionIcon"/
    )
    expect(persVue).not.toMatch(/class="settings-personalization-ai-btn"[\s\S]{0,360}<span>\{\{/)
  })
})

describe('Icon 审计 · P1 一致化契约', () => {
  it('2-14..2-21：Settings 危险/低频行尾按钮全部为 AppButton icon + 文案', () => {
    const settingsVue = readExt('pages/settings/SettingsSectionPanels.vue')
    const persVue = readExt('pages/settings/SettingsPersonalizationPanel.vue')

    expect(settingsVue).toMatch(
      /openDeleteAccountDialog[\s\S]{0,160}<AppIcon name="delete"[\s\S]{0,220}settings_privacy_delete_account/
    )
    expect(settingsVue).toMatch(
      /handleClearLocalMemory[\s\S]{0,160}<AppIcon name="delete"[\s\S]{0,240}settings_data_clear_device_action/
    )
    expect(settingsVue).toMatch(
      /handleDeleteCloudMemory[\s\S]{0,160}<AppIcon name="delete"[\s\S]{0,220}settings_privacy_delete_cloud/
    )
    expect(settingsVue).toMatch(
      /handleDeleteDualThreadContributedSketches[\s\S]{0,160}<AppIcon name="delete"[\s\S]{0,220}settings_login_migration_delete/
    )
    expect(settingsVue).toMatch(
      /handleClearLocalRecallAdaptation[\s\S]{0,160}<AppIcon name="eraser"[\s\S]{0,240}settings_personalization_clear_all_btn/
    )
    expect(settingsVue).toMatch(
      /handleClearBehaviorHistory[\s\S]{0,160}<AppIcon name="eraser"[\s\S]{0,220}settings_personalization_clear_all_btn/
    )
    expect(persVue).toMatch(
      /v-if="!clearAllConfirm"[\s\S]{0,600}<AppIcon name="delete"[\s\S]{0,160}settings_personalization_clear_all_btn/
    )
    expect(settingsVue).toMatch(
      /handleClearPagePreviewCache[\s\S]{0,160}<AppIcon name="brush_cleaning"[\s\S]{0,240}settings_media_clear_previews_action/
    )
    expect(settingsVue).toMatch(
      /handleExportLocalMemory[\s\S]{0,160}<AppIcon name="download"[\s\S]{0,220}settings_login_migration_export/
    )
    expect(settingsVue).toMatch(
      /data-testid="settings-restore-backup"[\s\S]{0,120}@click="handlePickRestoreBackupFile"[\s\S]{0,200}'upload'[\s\S]{0,360}settings_privacy_restore/
    )
  })

  it('2-9..2-13：弹窗/修复条/拆箱仪式/框选撤销/Toast 补文案且去 ban 歧义', () => {
    const recallVue = readExt('pages/sidepanel/components/RecallConversation.vue')
    expect(recallVue).not.toMatch(/portrait-pending-cluster[\s\S]*?<AppIcon name="ban"/)
    expect(recallVue).toMatch(
      /portraitApproveCluster[\s\S]{0,160}<AppIcon name="check"[\s\S]{0,120}t\('portrait_approve'\)/
    )
    expect(recallVue).toMatch(
      /portraitDeclineCluster[\s\S]{0,160}<AppIcon name="close"[\s\S]{0,120}t\('portrait_decline'\)/
    )

    const repairVue = readExt('pages/vault/VaultExcerptMediaRepairBar.vue')
    expect(repairVue).toMatch(
      /<AppButton[\s\S]{0,360}data-testid="vault-excerpt-media-repair-cancel"[\s\S]{0,360}<AppIcon name="square"[\s\S]{0,160}t\('vault_excerpt_media_repair_cancel'\)/
    )

    const unboxVue = readExt('ui/ImportUnboxRitual.vue')
    expect(unboxVue).toMatch(
      /<AppButton[\s\S]{0,360}data-testid="import-unbox-ritual-undo"[\s\S]{0,360}<AppIcon name="undo"[\s\S]{0,160}labels\.undo/
    )

    const renderTs = readExt('content/selection-toolbar/selection-toolbar-render.ts')
    const utilsTs = readExt('content/selection-toolbar/selection-toolbar-utils.ts')
    expect(renderTs).toContain('saved-undo-label')
    expect(utilsTs).toContain('.saved-undo-label')

    const toastVue = readExt('ui/AppToast.vue')
    expect(toastVue).toMatch(
      /<AppIcon v-if="props\.action\.icon"[\s\S]{0,120}<span>\{\{\s*props\.action\.label\s*\}\}<\/span>/
    )
  })

  it('2-22：12 处独立错误/空态重试统一为 refresh + 重试文案（行内小图/状态行保留纯 icon）', () => {
    const standaloneRetryFiles = [
      'pages/sidepanel/components/ColdStartGate.vue',
      'pages/sidepanel/components/SidePanelEmptyState.vue',
      'pages/sidepanel/components/RecallConversation.vue',
      'pages/vault/VaultResultContent.vue',
      'pages/vault/ExcerptVaultList.vue',
      'pages/detail/Detail.vue',
      'pages/detail/DetailNoteTimeline.vue',
      'pages/review/ReviewPage.vue',
      'pages/getting-started/GettingStartedBookmarksPanel.vue'
    ]
    for (const rel of standaloneRetryFiles) {
      const src = readExt(rel)
      expect(src, `${rel} 不得再有裸 AppIconButton refresh 重试`).not.toMatch(
        /<AppIconButton\b[\s\S]{0,360}<AppIcon name="refresh"/
      )
      expect(src, `${rel} 应使用 AppButton + refresh`).toMatch(
        /<AppButton\b[\s\S]{0,520}<AppIcon name="refresh"/
      )
    }

    const settingsVue = readExt('pages/settings/SettingsSectionPanels.vue')
    expect(settingsVue).not.toMatch(
      /<AppIconButton\b[\s\S]{0,280}action_retry[\s\S]{0,280}<AppIcon name="refresh"/
    )

    const persVue = readExt('pages/settings/SettingsPersonalizationPanel.vue')
    expect(persVue).toMatch(
      /loadState === 'error'[\s\S]{0,420}<AppButton[\s\S]{0,360}<AppIcon name="refresh"[\s\S]{0,120}t\('action_retry'\)/
    )

    const imgPhVue = readExt('pages/detail/excerpt-markdown/ExcerptRemoteImagePlaceholder.vue')
    expect(imgPhVue).toMatch(
      /<figure[\s\S]*?<AppIcon name="refresh" size="14px" \/>\s*\{\{\s*retryLabel\s*\}\}/
    )
  })
})

describe('Icon 审计 · P2 去噪与微调契约', () => {
  it('1-1：ImportUnboxRitual 失败明细抽屉关闭改为纯 close icon + title/aria-label', () => {
    const unboxVue = readExt('ui/ImportUnboxRitual.vue')
    expect(unboxVue).toMatch(
      /import-unbox-ritual__fail-drawer-head[\s\S]{0,280}<AppIconButton[\s\S]{0,260}:title="labels\.failDrawerClose"[\s\S]{0,120}:aria-label="labels\.failDrawerClose"[\s\S]{0,140}<AppIcon name="close"/
    )
    expect(unboxVue).not.toMatch(
      /import-unbox-ritual__fail-drawer-head[\s\S]{0,280}\{\{\s*labels\.failDrawerClose\s*\}\}/
    )
  })

  it('1-2：SidePanelFloatDock 结果退出条移除底栏冗余「跳过」，保留右上角 close', () => {
    const dockVue = readExt('pages/sidepanel/components/SidePanelFloatDock.vue')
    expect(dockVue).not.toContain('popup_outcome_exit_skip')
    expect(dockVue).toMatch(
      /recall-outcome-exit__header[\s\S]{0,360}@click="emit\('outcomeExitSkip'\)"[\s\S]{0,120}<AppIcon name="close"/
    )
  })

  it('1-3：ManualExcerptCaptureModal 自动识别来源药丸内撤销改为纯 undo icon + title/aria-label', () => {
    const modalVue = readExt('pages/vault/ManualExcerptCaptureModal.vue')
    expect(modalVue).toMatch(
      /class="manual-excerpt-undo-btn"[\s\S]{0,260}:title="t\('manual_excerpt_source_auto_undo'\)"[\s\S]{0,120}:aria-label="t\('manual_excerpt_source_auto_undo'\)"[\s\S]{0,180}<AppIcon name="undo"/
    )
    expect(modalVue).not.toMatch(
      /manual-excerpt-undo-btn[\s\S]{0,280}\{\{\s*t\('manual_excerpt_source_auto_undo'\)\s*\}\}/
    )
  })

  it('③ 微调：Detail Markdown 切换用 eye/code；LoginMigrationDialog 一级删除补 delete + danger', () => {
    const detailVue = readExt('pages/detail/Detail.vue')
    expect(detailVue).toMatch(
      /excerptViewMode = 'formatted'[\s\S]{0,240}<AppIcon name="eye"[\s\S]{0,120}detail_excerpt_view_formatted/
    )
    expect(detailVue).toMatch(
      /excerptViewMode = 'original'[\s\S]{0,240}<AppIcon name="code"[\s\S]{0,120}detail_excerpt_view_original/
    )

    const migrationVue = readExt('pages/shared/LoginMigrationDialog.vue')
    expect(migrationVue).toMatch(
      /tone="danger"[\s\S]{0,280}@click="openDeleteConfirm"[\s\S]{0,120}<AppIcon name="delete"[\s\S]{0,120}settings_login_migration_delete/
    )
  })

  it('已定版四项保持不变（破坏性确认/批注行删除/复制散花/新增批注）', () => {
    const confirmVue = readExt('ui/AppConfirmModal.vue')
    expect(confirmVue).toContain('resolvedConfirmIcon')
    expect(confirmVue).toContain('confirmVisibleLabel')
    const timelineVue = readExt('pages/detail/DetailNoteTimeline.vue')
    expect(timelineVue).toContain('name="delete_key"')
    expect(timelineVue).toContain('name="message_square_plus"')
    const detailVue = readExt('pages/detail/Detail.vue')
    expect(detailVue).toMatch(/AppMicroConfirm[\s\S]{0,120}<AppIcon name="content_copy"/)
  })
})
