/**
 * Vault 书签标题链接 + 卡主激活分流契约。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const treeRow = readFileSync(resolve(import.meta.dirname, 'BookmarkVaultTreeRow.vue'), 'utf8')
const flatList = readFileSync(resolve(import.meta.dirname, 'ExcerptVaultList.vue'), 'utf8')
const vault = readFileSync(resolve(import.meta.dirname, 'Vault.vue'), 'utf8')
const rows = readFileSync(resolve(import.meta.dirname, 'vault-excerpt-list-rows.ts'), 'utf8')

describe('Vault 书签标题链接与主激活', () => {
  it('树行：标题为 a 链原 URL；tabindex=-1；点击 navigate false', () => {
    expect(treeRow).toMatch(/<a[\s\S]*?:href="row\.url"/)
    expect(treeRow).toMatch(/target="_blank"/)
    expect(treeRow).toMatch(/rel="noopener noreferrer"/)
    expect(treeRow).toMatch(/tabindex="-1"/)
    expect(treeRow).toMatch(/lib-item-title--link/)
    expect(treeRow).toMatch(/navigate:\s*false/)
    expect(treeRow).toMatch(/pointer-events:\s*auto|lib-item-title--link/)
  })

  it('树行主激活：有 memoryItemId 走 detail 分流', () => {
    expect(treeRow).toMatch(/resolveVaultBookmarkCardActivate|buildVaultBookmarkDetailHref/)
  })

  it('平铺行：书签标题 a 链 sourceUrl；emit openBookmark navigate false', () => {
    expect(flatList).toMatch(/row\.kind === 'bookmark'[\s\S]*?<a[\s\S]*?:href="row\.sourceUrl/)
    expect(flatList).toMatch(/lib-item-title--link/)
    expect(flatList).toMatch(/navigate:\s*false/)
    expect(flatList).toMatch(/openBookmark/)
  })

  it('平铺行 href 用 resolveVaultExcerptListRowHref（仅 Vault）', () => {
    expect(rows).toMatch(/resolveVaultExcerptListRowHref/)
    expect(rows).not.toMatch(/href:\s*getMemoryItemOpenHref\(item/)
  })

  it('Vault 收口：detail 打开不记 open；标题 navigate false 才记', () => {
    expect(vault).toMatch(/buildVaultBookmarkDetailHref|resolveVaultBookmarkCardActivate/)
    expect(vault).toMatch(/function handleOpenBookmark/)
    // navigate false → record；detail 主激活不走 record
    expect(vault).toMatch(
      /!payload\.navigate[\s\S]*?recordMemoryOpen|payload\.navigate === false[\s\S]*?recordMemoryOpen/
    )
  })

  it('标题链 auxclick：树行与平铺均有；只认中键 button===1', () => {
    expect(treeRow).toMatch(/@auxclick="handleBookmarkTitleLinkAuxclick"/)
    expect(treeRow).toMatch(
      /function handleBookmarkTitleLinkAuxclick[\s\S]*?event\.button !== 1[\s\S]*?handleBookmarkTitleLinkClick/
    )
    expect(flatList).toMatch(/@auxclick="handleBookmarkTitleLinkAuxclick\(\$event, row\)"/)
    expect(flatList).toMatch(
      /function handleBookmarkTitleLinkAuxclick[\s\S]*?event\.button !== 1[\s\S]*?handleBookmarkTitleLinkClick/
    )
  })
})
