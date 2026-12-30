/**
 * 称呼 → 问候：须订 preferred_name 信封，禁仅首帧水合后不再跟。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

describe('Side Panel 称呼问候同步契约', () => {
  it('挂载 watchPreferredNameStorage 并把信封值写入 preferredName', () => {
    const source = readFileSync(
      resolve(import.meta.dirname, 'bind-sidepanel-page-lifecycle.ts'),
      'utf8'
    )
    expect(source).toContain('watchPreferredNameStorage')
    expect(source).toContain('stopWatchPreferredName')
    expect(source).toMatch(
      /watchPreferredNameStorage\(\s*name\s*=>\s*\{\s*preferredName\.value\s*=\s*name/
    )
  })
})

describe('Settings 称呼编辑不抢草稿契约', () => {
  it('订信封；编辑中 / 保存中跳过覆写', () => {
    const lifecycle = readFileSync(
      resolve(import.meta.dirname, '../settings/use-settings-page-lifecycle.ts'),
      'utf8'
    )
    const account = readFileSync(
      resolve(import.meta.dirname, '../settings/use-settings-page-account.ts'),
      'utf8'
    )
    expect(lifecycle).toContain('watchPreferredNameStorage')
    expect(lifecycle).toMatch(/preferredNameEditing\.value\s*\|\|\s*savingPreferredName\.value/)
    // 失败：不回滚草稿、不退出编辑；原因贴钮旁 + micro confirm（非静默 toast）
    expect(account).not.toMatch(/preferredName\.value\s*=\s*previous/)
    expect(account).toContain("triggerMicroConfirm('settings:rename-preferred-name-save', 'error'")
  })
})
