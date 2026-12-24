/**
 * 长列表面 scrollbar-gutter 左右对称契约：
 * stable both-edges；Vault 内层真滚动挂子容器、外层 --inner-scroll 取消 gutter。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const pages = resolve(import.meta.dirname, '../pages')

function readPage(rel: string): string {
  return readFileSync(resolve(pages, rel), 'utf8')
}

describe('scrollbar-gutter 左右对称', () => {
  it('Vault / Settings / SidePanel 长面板用 stable both-edges', () => {
    const vault = readPage('vault/Vault.vue')
    const settings = readPage('settings/Settings.vue')
    const sideShell = readPage('sidepanel/sidepanel-shell.css')

    expect(vault).toMatch(/\.vault-tabs\s*\{[\s\S]*?scrollbar-gutter:\s*stable both-edges/)
    expect(vault).toMatch(/\.vault-panel-body\s*\{[\s\S]*?scrollbar-gutter:\s*stable both-edges/)
    expect(settings).toMatch(
      /\.settings-section-tabs\s*\{[\s\S]*?scrollbar-gutter:\s*stable both-edges/
    )
    expect(settings).toMatch(/\.settings-panel\s*\{[\s\S]*?scrollbar-gutter:\s*stable both-edges/)
    expect(sideShell).toMatch(
      /\.recall-banner-stack__body\s*\{[\s\S]*?scrollbar-gutter:\s*stable both-edges/
    )
    expect(sideShell).toMatch(/\.recall-body\s*\{[\s\S]*?scrollbar-gutter:\s*stable both-edges/)
  })

  it('Vault 内层列表 gutter 在真滚动子容器；--inner-scroll 外层取消', () => {
    const vault = readPage('vault/Vault.vue')
    const excerpts = readPage('vault/ExcerptVaultList.vue')
    const tree = readPage('vault/BookmarkVaultTree.vue')

    expect(vault).toMatch(/\.vault-panel-body--inner-scroll\s*\{[\s\S]*?scrollbar-gutter:\s*auto/)
    expect(excerpts).toMatch(
      /\.excerpt-vault-scroll\s*\{[\s\S]*?scrollbar-gutter:\s*stable both-edges/
    )
    expect(tree).toMatch(/\.bookmark-tree-scroll\s*\{[\s\S]*?scrollbar-gutter:\s*stable both-edges/)
  })

  it('禁回退为仅右侧 stable（无 both-edges）', () => {
    const vault = readPage('vault/Vault.vue')
    const settings = readPage('settings/Settings.vue')
    const sideShell = readPage('sidepanel/sidepanel-shell.css')
    const sources = [vault, settings, sideShell]
    for (const src of sources) {
      const singles = src.match(/scrollbar-gutter:\s*stable\s*;/g) ?? []
      expect(singles, '发现仅右侧 stable，须 both-edges').toHaveLength(0)
    }
  })
})
