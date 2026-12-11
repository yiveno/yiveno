/**
 * RULE-1：project.mdc 组件查表薄指针路径须真实存在（红绿探针留仓）。
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

const REPO_ROOT = join(import.meta.dirname, '../../../..')
const PROJECT_MDC = join(REPO_ROOT, '.cursor/rules/project.mdc')

/** §6.5 矩阵 13 个 App 原语（AppSelect 暂缓不入表）。 */
const APP_PRIMITIVES = [
  'extension/src/infrastructure/ui/AppButton.vue',
  'extension/src/infrastructure/ui/AppIconButton.vue',
  'extension/src/infrastructure/ui/AppButtonGroup.vue',
  'extension/src/infrastructure/ui/AppInput.vue',
  'extension/src/infrastructure/ui/AppTextarea.vue',
  'extension/src/infrastructure/ui/AppSwitch.vue',
  'extension/src/infrastructure/ui/AppCheckbox.vue',
  'extension/src/infrastructure/ui/AppRadioGroup.vue',
  'extension/src/infrastructure/ui/AppMenuButton.vue',
  'extension/src/infrastructure/ui/AppFieldRow.vue',
  'extension/src/infrastructure/ui/AppModal.vue',
  'extension/src/infrastructure/ui/AppConfirmModal.vue',
  'extension/src/infrastructure/ui/AppToast.vue'
] as const

/** §6.3 四大 PageShell 代表路径。 */
const PAGE_SHELLS = [
  'extension/src/pages/settings/Settings.vue',
  'extension/src/pages/vault/Vault.vue',
  'extension/src/pages/detail/Detail.vue',
  'extension/src/pages/sidepanel/SidePanel.vue'
] as const

function assertPathsExist(paths: readonly string[]): void {
  const missing = paths.filter(rel => !existsSync(join(REPO_ROOT, rel)))
  expect(missing, `路径不存在: ${missing.join(', ')}`).toEqual([])
}

describe('RULE-1 设计标准 §6 规则指针', () => {
  it('project.mdc 含组件查表薄指针并指向设计标准 §6', () => {
    const text = readFileSync(PROJECT_MDC, 'utf8')
    expect(text).toMatch(/组件查表|RULE-1/)
    expect(text).toMatch(/Yiveno-设计标准-v1\.md/)
    expect(text).toMatch(/§\s*6|第\s*6\s*节/)
    expect(text).toMatch(/左.*取消|取消.*右|页脚按钮/)
  })

  it('绿灯：13 个 App 原语 + 四大 PageShell 路径均存在', () => {
    expect(APP_PRIMITIVES).toHaveLength(13)
    expect(PAGE_SHELLS).toHaveLength(4)
    assertPathsExist(APP_PRIMITIVES)
    assertPathsExist(PAGE_SHELLS)
  })

  it('红灯：不存在的路径会被检出', () => {
    expect(existsSync(join(REPO_ROOT, 'extension/src/infrastructure/ui/AppDoesNotExist.vue'))).toBe(
      false
    )
  })
})
