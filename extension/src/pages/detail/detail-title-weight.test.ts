/**
 * 扩展页 h1 字重统一 600（含回退；UIUX-18）。
 * 页头主标题经共享 `.ui-page-title`（extension-ui.css）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('扩展页 h1 font-weight 600（UIUX-18）', () => {
  it('共享 .ui-page-title 为 semibold 600', () => {
    const source = readFileSync(
      resolve(import.meta.dirname, '../../styles/extension-ui.css'),
      'utf8'
    )
    expect(source).toMatch(
      /\.ui-page-title\s*\{[\s\S]*?font-weight:\s*var\(--font-weight-semibold,\s*600\)/
    )
  })

  it.each([
    ['Detail.vue', 'detail-title'],
    ['../settings/Settings.vue', 'settings-title'],
    ['../vault/Vault.vue', 'vault-title'],
    ['../review/ReviewPage.vue', 'review-title']
  ] as const)('%s 的 h1 挂 ui-page-title', (relative, titleClass) => {
    const source = readFileSync(resolve(import.meta.dirname, relative), 'utf8')
    expect(source).toMatch(new RegExp(`class="${titleClass} ui-page-title"`))
  })
})
