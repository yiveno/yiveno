/**
 * tips 胶囊化 · 成功类零 tips：仪式 / 微确认 / 确认窗完成后的报喜不得再走 AppToast.success。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const extensionSrc = resolve(import.meta.dirname, '..')

/** 允许保留：API 本体、测试、需决策 Undo tips（带 action）。 */
const ALLOW_PATH_FRAGMENTS = [
  '/ui/use-app-toast.ts',
  '/ui/use-app-toast.test.ts',
  '/ui/AppToast.test.ts',
  '/ui/app-toast-success-zero.contract.test.ts',
  '/ui/AppMicroConfirm.test.ts',
  '/ui/ImportUnboxRitual.contract.test.ts',
  '/ui/delete-shredder-ritual-wiring.contract.test.ts',
  '/pages/shared/use-login-migration-dialog.test.ts'
]

function walkTsVue(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist') continue
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      walkTsVue(full, out)
      continue
    }
    if (/\.(ts|vue)$/.test(name)) out.push(full)
  }
  return out
}

function isAllowed(path: string): boolean {
  return ALLOW_PATH_FRAGMENTS.some(frag => path.includes(frag))
}

describe('成功类 tips 调用点清零', () => {
  it('生产路径无 showToastSuccess / 无裸 success 报喜（Undo 决策除外）', () => {
    const files = walkTsVue(extensionSrc)
    const offenders: string[] = []

    for (const file of files) {
      if (isAllowed(file)) continue
      const src = readFileSync(file, 'utf8')
      if (src.includes('showToastSuccess')) {
        offenders.push(`${file}: showToastSuccess`)
        continue
      }
      // 画像软删 Undo = 需决策，允许 tone:success + action
      if (/tone:\s*['"]success['"]/.test(src) && !src.includes('action:')) {
        offenders.push(`${file}: tone:success without action`)
      }
      if (/\.success\(\s*t\(/.test(src)) {
        offenders.push(`${file}: .success(t(...))`)
      }
    }

    expect(offenders).toEqual([])
  })

  it('Vault 碎纸回本不再叠删除成功 tips', () => {
    const vault = readFileSync(resolve(extensionSrc, 'pages/vault/Vault.vue'), 'utf8')
    expect(vault).toContain('consumeDetailDeleteSuccessNotice')
    expect(vault).not.toContain("showToastSuccess(t('vault_delete_success'))")
    expect(vault).not.toContain('showToastSuccess')
  })

  it('SettingsPersonalization 仅保留带 action 的决策 tips', () => {
    const panel = readFileSync(
      resolve(extensionSrc, 'pages/settings/SettingsPersonalizationPanel.vue'),
      'utf8'
    )
    expect(panel).toContain("tone: 'success'")
    expect(panel).toContain('action:')
    expect(panel).not.toContain('showToastSuccess')
  })
})
