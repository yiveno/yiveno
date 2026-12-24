/**
 * 空 message 门禁：红探针证明 `""` 可被检出；故意空格前缀不算空。
 */
import { describe, expect, it } from 'vitest'

import { findEmptyLocaleMessages } from '@/infrastructure/i18n/find-empty-locale-messages'

describe('findEmptyLocaleMessages', () => {
  it('红探针：message 为空串 → 列入', () => {
    expect(
      findEmptyLocaleMessages({
        ok: { message: 'Hello' },
        vault_empty_bookmarks_body: { message: '' },
        missing_message: {}
      })
    ).toEqual(['missing_message', 'vault_empty_bookmarks_body'])
  })

  it('故意单空格前缀长度 > 0 → 不算空', () => {
    expect(
      findEmptyLocaleMessages({
        popup_empty_no_memory_body_prefix: { message: ' ' }
      })
    ).toEqual([])
  })
})
