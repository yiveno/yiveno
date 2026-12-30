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

  it('2-6：Vault 浏览工具栏「进入批量编辑」使用 list_checks + 短文案，不再用 square_pen', () => {
    const vaultVue = readExt('pages/vault/Vault.vue')
    expect(vaultVue).not.toMatch(/vault-batch-enter[\s\S]{0,400}square_pen/)
    expect(vaultVue).toMatch(
      /<AppButton[\s\S]{0,360}data-testid="vault-batch-enter"[\s\S]{0,360}<AppIcon name="list_checks"[\s\S]{0,160}t\('vault_batch_enter'\)/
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

  it('2-5：Settings 偏好文本域 AI「优化表达」为 sparkles/loader_circle + 短文案', () => {
    const persVue = readExt('pages/settings/SettingsPersonalizationPanel.vue')
    expect(persVue).toMatch(
      /<AppButton[\s\S]{0,420}class="settings-personalization-ai-btn"[\s\S]{0,360}<AppIcon :name="aiActionIcon"[\s\S]{0,240}settings_personalization_ai_optimize/
    )
  })
})
