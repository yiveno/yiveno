import { describe, expect, it } from 'vitest'

import {
  resolveRecallCardClickAction,
  resolveRecallCardOpenAction
} from '@/pages/sidepanel/recall-result-card-interaction'

describe('resolveRecallCardOpenAction 三出口', () => {
  const base = {
    memoryItemId: 'mem-1',
    detailUrl: 'chrome-extension://test/detail.html?id=mem-1&type=bookmark',
    sourceUrl: 'https://example.com/doc',
    rank: 2
  }

  it('card：进详情，默认当前页；⌘/Ctrl 新标签', () => {
    expect(
      resolveRecallCardOpenAction({
        ...base,
        exit: 'card',
        metaKey: false,
        ctrlKey: false
      })
    ).toEqual({
      type: 'open',
      payload: {
        id: 'mem-1',
        url: base.detailUrl,
        openInNewTab: false,
        rank: 2
      }
    })

    expect(
      resolveRecallCardOpenAction({
        ...base,
        exit: 'card',
        metaKey: true,
        ctrlKey: false
      })
    ).toEqual({
      type: 'open',
      payload: {
        id: 'mem-1',
        url: base.detailUrl,
        openInNewTab: true,
        rank: 2
      }
    })
  })

  it('title：原文当前页；无原文 noop；⌘/Ctrl 新标签', () => {
    expect(
      resolveRecallCardOpenAction({
        ...base,
        exit: 'title',
        metaKey: false,
        ctrlKey: false
      })
    ).toEqual({
      type: 'open',
      payload: {
        id: 'mem-1',
        url: 'https://example.com/doc',
        openInNewTab: false,
        rank: 2
      }
    })

    expect(
      resolveRecallCardOpenAction({
        ...base,
        exit: 'title',
        sourceUrl: null,
        metaKey: false,
        ctrlKey: false
      })
    ).toEqual({ type: 'noop' })

    expect(
      resolveRecallCardOpenAction({
        ...base,
        exit: 'title',
        metaKey: false,
        ctrlKey: true
      })
    ).toEqual({
      type: 'open',
      payload: {
        id: 'mem-1',
        url: 'https://example.com/doc',
        openInNewTab: true,
        rank: 2
      }
    })
  })

  it('hover_open：原文固定新标签', () => {
    expect(
      resolveRecallCardOpenAction({
        ...base,
        exit: 'hover_open',
        metaKey: false,
        ctrlKey: false
      })
    ).toEqual({
      type: 'open',
      payload: {
        id: 'mem-1',
        url: 'https://example.com/doc',
        openInNewTab: true,
        rank: 2
      }
    })
  })
})

describe('resolveRecallCardClickAction', () => {
  const base = {
    memoryItemId: 'mem-1',
    url: 'chrome-extension://test/detail.html?id=mem-1&type=bookmark',
    rank: 2,
    metaKey: false,
    ctrlKey: false
  }

  it('默认模式：当前标签打开详情', () => {
    expect(resolveRecallCardClickAction(base)).toEqual({
      type: 'open',
      payload: { id: 'mem-1', url: base.url, openInNewTab: false, rank: 2 }
    })
  })

  it('⌘/Ctrl 点击：新开标签', () => {
    expect(
      resolveRecallCardClickAction({
        ...base,
        metaKey: true
      })
    ).toEqual({
      type: 'open',
      payload: { id: 'mem-1', url: base.url, openInNewTab: true, rank: 2 }
    })

    expect(
      resolveRecallCardClickAction({
        ...base,
        ctrlKey: true
      })
    ).toEqual({
      type: 'open',
      payload: { id: 'mem-1', url: base.url, openInNewTab: true, rank: 2 }
    })
  })
})
