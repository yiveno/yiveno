import { describe, expect, it } from 'vitest'

import {
  MEMORY_TYPE_ICON_NAMES,
  MEMORY_TYPE_ICON_SIZE,
  resolveCaptureEchoTierIcon,
  resolveMemoryItemKindIcon,
  resolveMemoryTypeFilterIcon
} from '@/ui/icons/memory-type-icons'

describe('memory-type-icons', () => {
  it('定版映射：划重点 highlighter · 书签 bookmark · 全部 layers', () => {
    expect(MEMORY_TYPE_ICON_NAMES).toEqual({
      all: 'layers',
      text_excerpt: 'highlighter',
      bookmark: 'bookmark'
    })
    expect(MEMORY_TYPE_ICON_SIZE).toBe('16px')
  })

  it('resolve 函数与闭集一致', () => {
    expect(resolveMemoryTypeFilterIcon('all')).toBe('layers')
    expect(resolveMemoryTypeFilterIcon('text_excerpt')).toBe('highlighter')
    expect(resolveMemoryTypeFilterIcon('bookmark')).toBe('bookmark')
    expect(resolveMemoryItemKindIcon('text_excerpt')).toBe('highlighter')
    expect(resolveMemoryItemKindIcon('bookmark')).toBe('bookmark')
  })

  it('保存回响 tier → 类型 icon', () => {
    expect(resolveCaptureEchoTierIcon(0)).toBe('highlighter')
    expect(resolveCaptureEchoTierIcon(1)).toBe('highlighter')
    expect(resolveCaptureEchoTierIcon(2)).toBe('bookmark')
  })
})
