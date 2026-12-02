import { describe, expect, it } from 'vitest'

import {
  buildVaultTypeLocationSearch,
  DEFAULT_VAULT_TYPE,
  VAULT_TYPE_TABS,
  parseVaultTypeFromLocationSearch,
  resolveVaultTypeTab,
  shouldShowVaultListCapNote
} from '@/core/memory/vault-tabs'

describe('vault-tabs', () => {
  it('默认类型为摘录，且侧栏摘录在前', () => {
    expect(DEFAULT_VAULT_TYPE).toBe('text_excerpt')
    expect(VAULT_TYPE_TABS[0]?.type).toBe('text_excerpt')
    expect(VAULT_TYPE_TABS[1]?.type).toBe('bookmark')
  })

  it('resolveVaultTypeTab 非法值回退摘录', () => {
    expect(resolveVaultTypeTab('bookmark').type).toBe('bookmark')
    expect(resolveVaultTypeTab('nope').type).toBe('text_excerpt')
    expect(resolveVaultTypeTab(undefined).type).toBe('text_excerpt')
  })

  it('parseVaultTypeFromLocationSearch 从 query 恢复 Tab', () => {
    expect(parseVaultTypeFromLocationSearch('?type=bookmark')).toBe('bookmark')
    expect(parseVaultTypeFromLocationSearch('type=text_excerpt')).toBe('text_excerpt')
    expect(parseVaultTypeFromLocationSearch('')).toBe('text_excerpt')
    expect(parseVaultTypeFromLocationSearch('?type=nope')).toBe('text_excerpt')
  })

  it('buildVaultTypeLocationSearch 默认摘录不写 type', () => {
    expect(buildVaultTypeLocationSearch('text_excerpt')).toBe('')
    expect(buildVaultTypeLocationSearch('bookmark')).toBe('?type=bookmark')
    expect(buildVaultTypeLocationSearch('text_excerpt', '?type=bookmark&x=1')).toBe('?x=1')
  })

  it('shouldShowVaultListCapNote 仅当总数大于已加载时为真', () => {
    expect(shouldShowVaultListCapNote(200, 200)).toBe(false)
    expect(shouldShowVaultListCapNote(201, 200)).toBe(true)
    expect(shouldShowVaultListCapNote(0, 0)).toBe(false)
  })
})
