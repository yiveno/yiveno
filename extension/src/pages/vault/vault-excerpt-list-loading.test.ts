import { describe, expect, it } from 'vitest'

import {
  shouldClearExcerptListLoading,
  shouldSetExcerptListLoadingOnFlatReload,
  shouldSetLoadStateReadyAfterBookmarkTree,
  shouldShowVaultListRefreshing
} from './vault-excerpt-list-loading'

describe('vault-excerpt-list-loading token 守卫', () => {
  it('仅当前 token 匹配时清除 loading', () => {
    expect(shouldClearExcerptListLoading(3, 3)).toBe(true)
    expect(shouldClearExcerptListLoading(2, 3)).toBe(false)
    expect(shouldClearExcerptListLoading(4, 3)).toBe(false)
  })
})

describe('shouldSetLoadStateReadyAfterBookmarkTree', () => {
  it('silent 不置 ready；非 silent 可置 ready', () => {
    expect(shouldSetLoadStateReadyAfterBookmarkTree(true)).toBe(false)
    expect(shouldSetLoadStateReadyAfterBookmarkTree(false)).toBe(true)
  })
})

describe('shouldSetExcerptListLoadingOnFlatReload', () => {
  it('ready 切 tab / 重拉不得置 excerptListLoading（防遮罩复发）', () => {
    expect(shouldSetExcerptListLoadingOnFlatReload('ready')).toBe(false)
  })

  it('仅非 ready（首屏 / 错误重试）才置 excerptListLoading', () => {
    expect(shouldSetExcerptListLoadingOnFlatReload('loading')).toBe(true)
    expect(shouldSetExcerptListLoadingOnFlatReload('error')).toBe(true)
  })
})

describe('shouldShowVaultListRefreshing', () => {
  it('仅 ready + 列表已有内容 + excerpt 重拉中才显示', () => {
    expect(
      shouldShowVaultListRefreshing({
        excerptListLoading: true,
        loadState: 'ready',
        listRowCount: 3
      })
    ).toBe(true)
    expect(
      shouldShowVaultListRefreshing({
        excerptListLoading: true,
        loadState: 'ready',
        listRowCount: 0
      })
    ).toBe(false)
    expect(
      shouldShowVaultListRefreshing({
        excerptListLoading: true,
        loadState: 'loading',
        listRowCount: 3
      })
    ).toBe(false)
    expect(
      shouldShowVaultListRefreshing({
        excerptListLoading: false,
        loadState: 'ready',
        listRowCount: 3
      })
    ).toBe(false)
  })

  it('ready 切 tab 默认不置 excerptListLoading → 不进刷新遮罩', () => {
    expect(shouldSetExcerptListLoadingOnFlatReload('ready')).toBe(false)
    expect(
      shouldShowVaultListRefreshing({
        excerptListLoading: shouldSetExcerptListLoadingOnFlatReload('ready'),
        loadState: 'ready',
        listRowCount: 12
      })
    ).toBe(false)
  })
})
