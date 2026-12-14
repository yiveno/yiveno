/**
 * Settings 数据清理：库空时禁用并附可见原因（UIUX-15）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const panelsSource = readFileSync(resolve(import.meta.dirname, 'SettingsSectionPanels.vue'), 'utf8')

describe('Settings 库空禁用清理钮（UIUX-15）', () => {
  it('清空本机记忆 / 清适应信号在 syncLocalCount===0 时禁用', () => {
    expect(panelsSource).toMatch(
      /data-testid="settings-clear-local-memory"[\s\S]*?syncLocalCount === 0/
    )
    expect(panelsSource).toMatch(
      /data-testid="settings-clear-recall-adaptation"[\s\S]*?syncLocalCount === 0/
    )
  })

  it('禁用时附 settings_data_clear_disabled_vault_empty 可见原因', () => {
    expect(panelsSource).toContain("t('settings_data_clear_disabled_vault_empty')")
    // 字段行：库空时 hint 展示禁用原因（DEF-11：须门控 syncStatusKnown，禁初值 0 猜空）
    expect(panelsSource).toMatch(
      /v-if="syncStatusKnown && syncLocalCount === 0"[\s\S]*?settings_data_clear_disabled_vault_empty[\s\S]*?settings-clear-local-memory/
    )
    expect(panelsSource).toMatch(
      /v-if="syncStatusKnown && syncLocalCount === 0"[\s\S]*?settings_data_clear_disabled_vault_empty[\s\S]*?settings-clear-recall-adaptation/
    )
  })
})
