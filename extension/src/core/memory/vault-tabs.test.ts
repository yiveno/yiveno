import { describe, expect, it } from 'vitest'

import {
  buildVaultQueryLocationSearch,
  buildVaultTypeLocationSearch,
  DEFAULT_VAULT_FILTER,
  isVaultBookmarkTreeBrowse,
  parseVaultQueryFromLocationSearch,
  VAULT_TYPE_FILTERS,
  parseVaultTypeFromLocationSearch,
  resolveVaultTypeFilter,
  shouldShowVaultListCapNote,
  vaultFilterToListType
} from '@/core/memory/vault-tabs'

describe('vault-tabs · 类型筛选', () => {
  it('默认筛选为全部，侧栏顺序全部→摘录→书签', () => {
    expect(DEFAULT_VAULT_FILTER).toBe('all')
    expect(VAULT_TYPE_FILTERS.map(tab => tab.filter)).toEqual(['all', 'text_excerpt', 'bookmark'])
  })

  it('resolveVaultTypeFilter 非法值回退全部', () => {
    expect(resolveVaultTypeFilter('bookmark').filter).toBe('bookmark')
    expect(resolveVaultTypeFilter('text_excerpt').filter).toBe('text_excerpt')
    expect(resolveVaultTypeFilter('all').filter).toBe('all')
    expect(resolveVaultTypeFilter('nope').filter).toBe('all')
    expect(resolveVaultTypeFilter(undefined).filter).toBe('all')
  })

  it('旧 type 参数映射：bookmark / text_excerpt；缺省与非法→全部', () => {
    expect(parseVaultTypeFromLocationSearch('?type=bookmark')).toBe('bookmark')
    expect(parseVaultTypeFromLocationSearch('type=text_excerpt')).toBe('text_excerpt')
    expect(parseVaultTypeFromLocationSearch('')).toBe('all')
    expect(parseVaultTypeFromLocationSearch('?type=nope')).toBe('all')
  })

  it('buildVaultTypeLocationSearch 全部不写 type；摘录/书签写入', () => {
    expect(buildVaultTypeLocationSearch('all')).toBe('')
    expect(buildVaultTypeLocationSearch('text_excerpt')).toBe('?type=text_excerpt')
    expect(buildVaultTypeLocationSearch('bookmark')).toBe('?type=bookmark')
    expect(buildVaultTypeLocationSearch('all', '?type=bookmark&x=1')).toBe('?x=1')
  })

  it('shouldShowVaultListCapNote 仅当总数大于已加载时为真', () => {
    expect(shouldShowVaultListCapNote(200, 200)).toBe(false)
    expect(shouldShowVaultListCapNote(201, 200)).toBe(true)
    expect(shouldShowVaultListCapNote(0, 0)).toBe(false)
  })

  it('书签树仅 bookmark 筛选浏览态；vaultFilterToListType 全部不传 type', () => {
    expect(isVaultBookmarkTreeBrowse('bookmark')).toBe(true)
    expect(isVaultBookmarkTreeBrowse('all')).toBe(false)
    expect(vaultFilterToListType('all')).toBeUndefined()
    expect(vaultFilterToListType('text_excerpt')).toBe('text_excerpt')
  })

  it('parse/buildVaultQueryLocationSearch 读写 q，并保留 type', () => {
    expect(parseVaultQueryFromLocationSearch('?q=retention')).toBe('retention')
    expect(parseVaultQueryFromLocationSearch('')).toBe('')
    expect(buildVaultQueryLocationSearch('retention')).toBe('?q=retention')
    expect(buildVaultQueryLocationSearch('retention', '?type=bookmark')).toBe(
      '?type=bookmark&q=retention'
    )
    expect(buildVaultQueryLocationSearch('', '?type=bookmark&q=old')).toBe('?type=bookmark')
  })
})
