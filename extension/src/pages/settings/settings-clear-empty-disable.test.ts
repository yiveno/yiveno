/**
 * Settings 数据清理：库空时禁用并附可见原因（UIUX-15）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const panelsSource = readFileSync(resolve(import.meta.dirname, 'SettingsSectionPanels.vue'), 'utf8')

describe('Settings 库空禁用清理钮（UIUX-15）', () => {
  it('清设备：活跃为 0 且无偏好/孤儿残留才禁用；清适应信号仍看 syncLocalCount', () => {
    expect(panelsSource).toMatch(
      /data-testid="settings-clear-local-memory"[\s\S]*?syncLocalCount === 0 && !hasClearableLocalResidue/
    )
    expect(panelsSource).toMatch(
      /data-testid="settings-clear-recall-adaptation"[\s\S]*?syncLocalCount === 0/
    )
  })

  it('禁用时附 settings_data_clear_disabled_vault_empty 可见原因', () => {
    expect(panelsSource).toContain("t('settings_data_clear_disabled_vault_empty')")
    // 清设备：须门控 syncStatusKnown，且无残留才提示空库
    expect(panelsSource).toMatch(
      /syncStatusKnown && syncLocalCount === 0 && !hasClearableLocalResidue[\s\S]*?settings_data_clear_disabled_vault_empty[\s\S]*?settings-clear-local-memory/
    )
    expect(panelsSource).toMatch(
      /v-if="syncStatusKnown && syncLocalCount === 0"[\s\S]*?settings_data_clear_disabled_vault_empty[\s\S]*?settings-clear-recall-adaptation/
    )
  })
})
