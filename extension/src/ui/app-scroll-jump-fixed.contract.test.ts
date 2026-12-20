/**
 * AppScrollJump 定位不变量：一律 fixed；接入点不得传 absolute；避让 inset 仍在。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(import.meta.dirname, '../..')

function readSrc(rel: string): string {
  return readFileSync(resolve(root, 'src', rel), 'utf8')
}

describe('AppScrollJump fixed 定位契约', () => {
  it('组件 hostStyle 硬编码 position:fixed；无 position prop', () => {
    const vue = readSrc('ui/AppScrollJump.vue')
    expect(vue).toMatch(/position:\s*'fixed'/)
    expect(vue).not.toMatch(/position\?:\s*'fixed'\s*\|\s*'absolute'/)
    expect(vue).not.toMatch(/position:\s*props\.position/)
  })

  it.each([
    'pages/sidepanel/SidePanel.vue',
    'pages/settings/Settings.vue',
    'pages/vault/ExcerptVaultList.vue',
    'pages/vault/BookmarkVaultTree.vue',
    'pages/vault/Vault.vue',
    'pages/detail/Detail.vue',
    'pages/review/ReviewPage.vue',
    'pages/getting-started/GettingStarted.vue'
  ] as const)('%s 使用 AppScrollJump 且不传 position', rel => {
    const source = readSrc(rel)
    expect(source).toMatch(/<AppScrollJump\b/)
    // 组件已无 position prop；接入点不得再写 position=
    expect(source).not.toMatch(/<AppScrollJump[^>]*\bposition=/)
  })

  it('Side Panel insetBottom 吃 recall-dock-clearance', () => {
    const source = readSrc('pages/sidepanel/SidePanel.vue')
    expect(source).toMatch(
      /inset-bottom="calc\(var\(--recall-dock-clearance\)\s*-\s*var\(--space-2xs\)\)"/
    )
  })

  it('Getting Started insetBottom 用同源常量且大于 footer', () => {
    const page = readSrc('pages/getting-started/GettingStarted.vue')
    const inset = readSrc('pages/getting-started/getting-started-scroll-jump-inset.ts')
    expect(page).toMatch(/:inset-bottom="GETTING_STARTED_SCROLL_JUMP_INSET_BOTTOM_CSS"/)
    expect(inset).toMatch(/GETTING_STARTED_SCROLL_JUMP_INSET_BOTTOM_CSS/)
    expect(inset).toMatch(/GETTING_STARTED_FOOTER_HEIGHT_CSS/)
  })
})
