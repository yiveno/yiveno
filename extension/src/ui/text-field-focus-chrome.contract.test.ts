/**
 * 文本输入焦点口径：单层边框变色 + 内阴影；禁止外圈 outline 叠成双框。
 * 覆盖扩展 AppInput / AppTextarea；官网同类手写 input/textarea 同步断言。
 */
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const here = dirname(fileURLToPath(import.meta.url))
const repoRoot = resolve(here, '../../..')

function read(rel: string): string {
  return readFileSync(resolve(repoRoot, rel), 'utf8')
}

describe('文本输入焦点：单层边框（禁外圈 outline）', () => {
  it('AppInput / AppTextarea 默认焦点无外圈 outline，用 border + inset', () => {
    const input = read('extension/src/ui/AppInput.vue')
    const textarea = read('extension/src/ui/AppTextarea.vue')

    for (const src of [input, textarea]) {
      expect(src).toMatch(/border-color:\s*var\(--app-(?:input|textarea)-focus-border/)
      expect(src).toMatch(/inset 0 0 0 1px var\(--focus-ring\)/)
      expect(src).toMatch(/:focus-within[\s\S]*?outline:\s*none/)
    }

    expect(input).not.toMatch(/--app-input-focus-outline,\s*2px solid var\(--focus-ring\)/)
    expect(textarea).not.toMatch(/--app-textarea-focus-outline,\s*2px solid var\(--focus-ring\)/)
  })

  it('官网登录 / 卸载反馈文本框与扩展同口径', () => {
    const login = read('website/src/components/LoginForm.vue')
    const uninstall = read('website/src/components/ExtensionUninstalledPage.vue')

    expect(login).toMatch(/\.login-form__input:focus-visible\s*\{[\s\S]*?outline:\s*none/)
    expect(login).toMatch(/\.login-form__input:focus-visible\s*\{[\s\S]*?inset 0 0 0 1px/)
    expect(login).toMatch(/\.login-form__otp-row:focus-within\s*\{[\s\S]*?outline:\s*none/)
    expect(uninstall).toMatch(/\.uninstall__custom-input:focus-visible\s*\{[\s\S]*?outline:\s*none/)
    expect(uninstall).toMatch(/\.uninstall__textarea:focus-visible\s*\{[\s\S]*?inset 0 0 0 1px/)
  })
})
