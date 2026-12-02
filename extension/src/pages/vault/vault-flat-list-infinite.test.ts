import { describe, expect, it } from 'vitest'

import {
  isVaultLoadSentinelInRange,
  VAULT_FLAT_LIST_LOAD_ROOT_MARGIN_PX
} from '@/pages/vault/vault-flat-list-infinite'

describe('vault 平铺无缝加载哨兵几何', () => {
  it('哨兵在 root 下方但落在 rootMargin 内 → 相交', () => {
    const root = { top: 0, bottom: 400 }
    const sentinel = { top: 500, bottom: 508 }
    expect(isVaultLoadSentinelInRange(sentinel, root, 600)).toBe(true)
  })

  it('哨兵远在 rootMargin 之外 → 不相交', () => {
    const root = { top: 0, bottom: 400 }
    const sentinel = { top: 1200, bottom: 1208 }
    expect(isVaultLoadSentinelInRange(sentinel, root, VAULT_FLAT_LIST_LOAD_ROOT_MARGIN_PX)).toBe(
      false
    )
  })

  it('哨兵在 root 上方外扩内 → 相交', () => {
    const root = { top: 200, bottom: 600 }
    const sentinel = { top: -100, bottom: -92 }
    expect(isVaultLoadSentinelInRange(sentinel, root, 600)).toBe(true)
  })
})
