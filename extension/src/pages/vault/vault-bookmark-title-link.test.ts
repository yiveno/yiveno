/**
 * Vault 书签标题链接 + 卡主激活分流契约。
 * 标题链已下沉 TypeCardBookmarkDocument；树行/平铺只接线 title-href 与 click/auxclick。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const treeRow = readFileSync(resolve(import.meta.dirname, 'BookmarkVaultTreeRow.vue'), 'utf8')
const flatList = readFileSync(resolve(import.meta.dirname, 'ExcerptVaultList.vue'), 'utf8')
const vault = readFileSync(resolve(import.meta.dirname, 'Vault.vue'), 'utf8')
const rows = readFileSync(resolve(import.meta.dirname, 'vault-excerpt-list-rows.ts'), 'utf8')
const typeCardBookmark = readFileSync(
  resolve(import.meta.dirname, '../../ui/TypeCardBookmarkDocument.vue'),
  'utf8'
)

describe('Vault 书签标题链接与主激活', () => {
  it('TypeCard 书签标题链：a + 原 URL 槽；tab 不抢主激活；点击冒泡 titleLinkClick', () => {
    expect(typeCardBookmark).toMatch(/:href="titleHref"/)
    expect(typeCardBookmark).toMatch(/target="_blank"/)
    expect(typeCardBookmark).toMatch(/rel="noopener noreferrer"/)
    expect(typeCardBookmark).toMatch(/type-card-bookmark-doc__title--link/)
    expect(typeCardBookmark).toMatch(/@click="emit\('titleLinkClick', \$event\)"/)
    expect(typeCardBookmark).toMatch(/@auxclick="emit\('titleLinkAuxclick', \$event\)"/)
  })

  it('树行：title-href=row.url；点击 navigate false', () => {
    expect(treeRow).toMatch(/:title-href="row\.url"/)
    expect(treeRow).toMatch(/@title-link-click="handleBookmarkTitleLinkClick"/)
    expect(treeRow).toMatch(/navigate:\s*false/)
  })

  it('树行主激活：有 memoryItemId 走 detail 分流', () => {
    expect(treeRow).toMatch(/resolveVaultBookmarkCardActivate|buildVaultBookmarkDetailHref/)
  })

  it('平铺行：书签 title-href=sourceUrl；emit openBookmark navigate false', () => {
    expect(flatList).toMatch(/:title-href="row\.kind === 'bookmark' \? row\.sourceUrl : undefined"/)
    expect(flatList).toMatch(/handleBookmarkTitleLinkClick\(row\)/)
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
    expect(vault).toMatch(
      /!payload\.navigate[\s\S]*?recordMemoryOpen|payload\.navigate === false[\s\S]*?recordMemoryOpen/
    )
  })

  it('标题链 auxclick：树行与平铺均有；只认中键 button===1', () => {
    expect(treeRow).toMatch(/@title-link-auxclick="handleBookmarkTitleLinkAuxclick"/)
    expect(treeRow).toMatch(
      /function handleBookmarkTitleLinkAuxclick[\s\S]*?event\.button !== 1[\s\S]*?handleBookmarkTitleLinkClick/
    )
    expect(flatList).toMatch(/handleBookmarkTitleLinkAuxclick\(event, row\)/)
    expect(flatList).toMatch(
      /function handleBookmarkTitleLinkAuxclick[\s\S]*?event\.button !== 1[\s\S]*?handleBookmarkTitleLinkClick/
    )
  })
})
