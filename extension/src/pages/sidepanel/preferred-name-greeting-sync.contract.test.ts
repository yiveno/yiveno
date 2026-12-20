/**
 * 称呼 → 问候：须订 preferred_name 信封，禁仅首帧水合后不再跟。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

describe('Side Panel 称呼问候同步契约', () => {
  it('挂载 watchPreferredNameStorage 并把信封值写入 preferredName', () => {
    const source = readFileSync(resolve(import.meta.dirname, 'SidePanel.vue'), 'utf8')
    expect(source).toContain('watchPreferredNameStorage')
    expect(source).toContain('stopWatchPreferredName')
    expect(source).toMatch(
      /watchPreferredNameStorage\(\s*name\s*=>\s*\{\s*preferredName\.value\s*=\s*name/
    )
  })
})

describe('Settings 称呼编辑不抢草稿契约', () => {
  it('订信封；编辑中 / 保存中跳过覆写', () => {
    const source = readFileSync(
      resolve(import.meta.dirname, '../settings/use-settings-page.ts'),
      'utf8'
    )
    expect(source).toContain('watchPreferredNameStorage')
    expect(source).toMatch(/preferredNameEditing\.value\s*\|\|\s*savingPreferredName\.value/)
    // 失败回滚旧值 + 真实错误 toast（非静默）
    expect(source).toMatch(/preferredName\.value\s*=\s*previous/)
    expect(source).toContain('showToastError(tAccountSyncError(response.errorCode))')
  })
})
