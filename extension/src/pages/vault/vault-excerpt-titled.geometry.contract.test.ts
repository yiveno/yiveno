/**
 * Vault 摘录暖纸卡几何 / CLS：Highlight 内容定高（估高 100 供骨架与未实测首帧）；
 * 书签恒 96 定高；header-actions 钉死 40 单行。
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

describe('Vault 摘录暖纸卡内容定高几何契约', () => {
  it('text_excerpt 未实测初始估高 100+gap；书签否', () => {
    expect(excerptVaultRowUsesTitledHeight({ kind: 'text_excerpt', title: '' })).toBe(true)
    expect(excerptVaultRowUsesTitledHeight({ kind: 'text_excerpt', title: 'T' })).toBe(true)
    expect(excerptVaultRowUsesTitledHeight({ kind: 'bookmark', title: 'B' })).toBe(false)
    expect(EXCERPT_VAULT_TITLED_ROW_HEIGHT).toBe(100)
    expect(getExcerptVaultRowStride(true)).toBe(100 + BOOKMARK_VAULT_ROW_GAP_PX)
  })

  it('列表：--titled class + TypeCardHighlightQuote；contain-intrinsic 108；尾槽 100；卡间仅 padding-bottom gap', () => {
    const vue = read('ExcerptVaultList.vue')
    expect(vue).toMatch(/'excerpt-vault-item--titled':\s*excerptVaultRowUsesTitledHeight\(row\)/)
    expect(vue).toMatch(/TypeCard[\s\S]*?mode="library"/)
    expect(vue).toMatch(/EXCERPT_VAULT_TITLED_ROW_HEIGHT/)
    expect(vue).toMatch(
      /\.excerpt-vault-item--titled\s*\{[\s\S]*?contain-intrinsic-size:\s*auto\s+108px/
    )
    expect(vue).toMatch(/\.excerpt-vault-tail\s*\{[\s\S]*?min-height:\s*100px/)
    // 卡间间距统一：仅 padding-bottom = --vault-list-row-gap；Highlight 不钉内联高
    expect(vue).toMatch(
      /\.excerpt-vault-item\s*\{[\s\S]*?margin:\s*0[\s\S]*?padding-bottom:\s*var\(--vault-list-row-gap/
    )
    expect(vue).not.toMatch(/height: `\$\{measured\}px`/)
  })

  it('type-card-form：无固定高、引文区 3 行截断、无展开入口', () => {
    const css = readFileSync(resolve(pagesDir, '../../ui/type-card-form.css'), 'utf8')
    expect(css).not.toMatch(/--type-card-highlight-card-height|--type-card-highlight-main-height/)
    expect(css).toMatch(/\.type-card-highlight-quote__quote::before/)
    expect(css).toMatch(/-webkit-line-clamp:\s*3/)
  })

  it('平铺骨架对齐估高 100；header-actions 钉死 40 单行 + 计数同宽', () => {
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
