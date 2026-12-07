import { describe, expect, it } from 'vitest'

import { resolveVaultListAriaLabelKey } from '@/pages/vault/vault-list-aria-label'

describe('resolveVaultListAriaLabelKey', () => {
  it('全部 Tab → vault_filter_all', () => {
    expect(resolveVaultListAriaLabelKey('all')).toBe('vault_filter_all')
  })

  it('摘录 Tab → vault_tab_excerpts', () => {
    expect(resolveVaultListAriaLabelKey('text_excerpt')).toBe('vault_tab_excerpts')
  })

  it('书签 Tab → vault_tab_bookmarks', () => {
    expect(resolveVaultListAriaLabelKey('bookmark')).toBe('vault_tab_bookmarks')
  })
})
