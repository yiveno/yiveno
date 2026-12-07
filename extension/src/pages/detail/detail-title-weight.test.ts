/**
 * 扩展页 h1 字重统一 600（含回退；UIUX-18）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('扩展页 h1 font-weight 600（UIUX-18）', () => {
  it.each([
    ['Detail.vue', '.detail-title'],
    ['../settings/Settings.vue', '.settings-title'],
    ['../vault/Vault.vue', '.vault-title'],
    ['../review/ReviewPage.vue', '.review-title']
  ] as const)('%s 的 h1 有 font-weight …600', (relative, selector) => {
    const source = readFileSync(resolve(import.meta.dirname, relative), 'utf8')
    const escaped = selector.replace('.', '\\.')
    expect(source).toMatch(
      new RegExp(
        `${escaped}\\s*\\{[\\s\\S]*?font-weight:\\s*var\\(--font-weight-semibold,\\s*600\\)`
      )
    )
  })
})
