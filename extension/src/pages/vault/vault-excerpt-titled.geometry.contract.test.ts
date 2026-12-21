/**
 * Vault 摘录 --titled 几何 / CLS：摘录恒双行 stride；空标题只填充；平铺骨架对齐 90；
 * header-actions 钉死 40 单行。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  EXCERPT_VAULT_TITLED_ROW_HEIGHT,
  excerptVaultRowUsesTitledHeight,
  getExcerptVaultRowStride
} from '@/core/memory/vault-excerpt-virtual-list'
import { BOOKMARK_VAULT_ROW_GAP_PX } from '@/core/memory/bookmark-vault-index'

const pagesDir = resolve(import.meta.dirname)

function read(rel: string): string {
  return readFileSync(resolve(pagesDir, rel), 'utf8')
}

describe('Vault 摘录 --titled 几何契约', () => {
  it('text_excerpt 有无 title 均双行；书签否；stride=90+gap', () => {
    expect(excerptVaultRowUsesTitledHeight({ kind: 'text_excerpt', title: '' })).toBe(true)
    expect(excerptVaultRowUsesTitledHeight({ kind: 'text_excerpt', title: 'T' })).toBe(true)
    expect(excerptVaultRowUsesTitledHeight({ kind: 'bookmark', title: 'B' })).toBe(false)
    expect(EXCERPT_VAULT_TITLED_ROW_HEIGHT).toBe(90)
    expect(getExcerptVaultRowStride(true)).toBe(90 + BOOKMARK_VAULT_ROW_GAP_PX)
  })

  it('列表：--titled class + 双行栈空槽；contain-intrinsic 98', () => {
    const vue = read('ExcerptVaultList.vue')
    expect(vue).toMatch(/'excerpt-vault-item--titled':\s*excerptVaultRowUsesTitledHeight\(row\)/)
    expect(vue).toMatch(/lib-item-excerpt-stack/)
    expect(vue).toMatch(/lib-item-title--slot/)
    expect(vue).toMatch(/EXCERPT_VAULT_TITLED_ROW_HEIGHT/)
    expect(vue).toMatch(
      /\.excerpt-vault-item--titled\s*\{[\s\S]*?contain-intrinsic-size:\s*auto\s+98px/
    )
    expect(vue).toMatch(/\.excerpt-vault-tail\s*\{[\s\S]*?min-height:\s*90px/)
  })

  it('卡片 CSS：摘录栈两行 grid 定高；空槽 visibility hidden', () => {
    const css = readFileSync(resolve(pagesDir, '../../ui/vault-item-card-content.css'), 'utf8')
    expect(css).toMatch(
      /\.lib-item-excerpt-stack\s*\{[\s\S]*?grid-template-rows:[\s\S]*?var\(--text-body\)/
    )
    expect(css).toMatch(/\.lib-item-title--slot/)
    expect(css).toMatch(/\.lib-item-body--slot/)
  })

  it('平铺骨架对齐双行 90；header-actions 钉死 40 单行 + 计数同宽', () => {
    const result = read('VaultResultContent.vue')
    const vault = read('Vault.vue')
    expect(result).toMatch(/EXCERPT_VAULT_TITLED_ROW_HEIGHT/)
    expect(result).toMatch(/flatSkeletonCardHeightPx/)
    expect(result).toMatch(/vault-skeleton-card__main--titled/)
    expect(vault).toMatch(
      /\.vault-panel-header-actions\s*\{[\s\S]*?height:\s*40px[\s\S]*?max-height:\s*40px/
    )
    expect(vault).toMatch(/\.vault-panel-header-actions\s*\{[\s\S]*?flex-wrap:\s*nowrap/)
    expect(vault).toMatch(/\.vault-asset-total\s*\{[\s\S]*?min-width:\s*12ch/)
    expect(vault).toMatch(/\.vault-asset-total--slot\s*\{[\s\S]*?min-width:\s*12ch/)
  })
})
