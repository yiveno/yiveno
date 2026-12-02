import { describe, expect, it } from 'vitest'

import {
  concatVaultPages,
  paginateVaultItems,
  sliceVaultPage
} from '@/core/memory/vault-list-pagination'

describe('vault-list-pagination', () => {
  it('分页切片不重不漏：并集等于全集', () => {
    const all = Array.from({ length: 17 }, (_, i) => `item-${i}`)
    const pages = paginateVaultItems(all, 5)
    expect(pages).toHaveLength(4)
    expect(pages[0]).toEqual(all.slice(0, 5))
    expect(pages[3]).toEqual(all.slice(15, 17))
    expect(concatVaultPages(pages)).toEqual(all)
    expect(new Set(concatVaultPages(pages)).size).toBe(all.length)
  })

  it('sliceVaultPage 越界安全', () => {
    expect(sliceVaultPage(['a', 'b'], 10, 5)).toEqual([])
    expect(sliceVaultPage(['a', 'b', 'c'], 1, 10)).toEqual(['b', 'c'])
    expect(sliceVaultPage(['a'], -1, 1)).toEqual(['a'])
  })
})
