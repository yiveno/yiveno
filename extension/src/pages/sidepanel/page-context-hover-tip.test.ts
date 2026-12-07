import { describe, expect, it } from 'vitest'

import { resolvePageContextHoverTip } from '@/pages/sidepanel/page-context-hover-tip'

describe('resolvePageContextHoverTip', () => {
  it('title 与 hint 相同只留 title', () => {
    expect(resolvePageContextHoverTip('Don’t use this page', 'Don’t use this page')).toEqual({
      title: 'Don’t use this page',
      hint: ''
    })
  })

  it('title 与 hint 不同都保留', () => {
    expect(resolvePageContextHoverTip('All', 'Bookmarks and excerpts')).toEqual({
      title: 'All',
      hint: 'Bookmarks and excerpts'
    })
  })

  it('空 title 不展示气泡', () => {
    expect(resolvePageContextHoverTip('', 'hint')).toEqual({ title: '', hint: '' })
  })
})
