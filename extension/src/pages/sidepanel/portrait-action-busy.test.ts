import { describe, expect, it } from 'vitest'

import {
  portraitActionFailureToastKey,
  selectIdlePortraitFactIds,
  shouldSkipPortraitFactAction
} from './portrait-action-busy'

describe('portrait-action-busy 守卫', () => {
  it('单条：busy 集合含 factId 时跳过', () => {
    const busy = new Set(['a', 'b'])
    expect(shouldSkipPortraitFactAction(busy, 'a')).toBe(true)
    expect(shouldSkipPortraitFactAction(busy, 'c')).toBe(false)
  })

  it('整簇：过滤已 busy；全 busy 得空数组', () => {
    const busy = new Set(['a', 'b'])
    expect(selectIdlePortraitFactIds(busy, ['a', 'b', 'c'])).toEqual(['c'])
    expect(selectIdlePortraitFactIds(busy, ['a', 'b'])).toEqual([])
    expect(selectIdlePortraitFactIds(new Set(), ['x'])).toEqual(['x'])
  })

  it('失败 toast：全失败 / 部分失败 / 无失败', () => {
    expect(portraitActionFailureToastKey(0, 2)).toBe('portrait_action_failed')
    expect(portraitActionFailureToastKey(1, 1)).toBe('portrait_action_partial_failed')
    expect(portraitActionFailureToastKey(2, 0)).toBe(null)
  })
})
