import { describe, expect, it } from 'vitest'

import {
  buildAutoExtractUrlIndex,
  resolveAutoExtractEntryForUrl
} from '@/pages/vault/vault-auto-extract-index'

describe('vault-auto-extract-index', () => {
  it('按 sourceUrl 建索引；空 sourceUrl 忽略', () => {
    const index = buildAutoExtractUrlIndex(
      [
        { id: 'a', sourceUrl: 'https://example.com/a' },
        { id: 'b', sourceUrl: '   ' },
        { id: 'c', sourceUrl: 'https://example.com/c' }
      ],
      'chrome-extension://x/detail.html'
    )
    expect(index.size).toBe(2)
    expect(index.get('https://example.com/a')?.id).toBe('a')
    expect(resolveAutoExtractEntryForUrl(index, 'https://example.com/a/#hash')?.id).toBe('a')
    expect(resolveAutoExtractEntryForUrl(index, 'https://example.com/missing')).toBeNull()
  })
})
