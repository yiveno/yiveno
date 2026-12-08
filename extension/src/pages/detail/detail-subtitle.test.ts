import { describe, expect, it } from 'vitest'

import {
  resolveDetailSubtitleKey,
  shouldReserveExtractedBadgeSlot
} from '@/pages/detail/detail-subtitle'

describe('resolveDetailSubtitleKey', () => {
  it('未就绪不展示副标题（避免固定原页暗示）', () => {
    expect(
      resolveDetailSubtitleKey({
        ready: false,
        kind: 'selection',
        hasOpenableSource: true
      })
    ).toBeNull()
  })

  it('无原页手动录入 → detail_subtitle_manual', () => {
    expect(
      resolveDetailSubtitleKey({
        ready: true,
        kind: 'manual',
        hasOpenableSource: false
      })
    ).toBe('detail_subtitle_manual')
  })

  it('有可打开原页的手动录入仍用通用副标题', () => {
    expect(
      resolveDetailSubtitleKey({
        ready: true,
        kind: 'manual',
        hasOpenableSource: true
      })
    ).toBe('detail_subtitle')
  })

  it('划词 / 自动提炼用通用副标题', () => {
    expect(
      resolveDetailSubtitleKey({
        ready: true,
        kind: 'selection',
        hasOpenableSource: true
      })
    ).toBe('detail_subtitle')
    expect(
      resolveDetailSubtitleKey({
        ready: true,
        kind: 'auto_extract',
        hasOpenableSource: true
      })
    ).toBe('detail_subtitle')
  })
})

describe('shouldReserveExtractedBadgeSlot', () => {
  it('有 sourceUrl 且非 auto_extract 时预留槽位', () => {
    expect(
      shouldReserveExtractedBadgeSlot({
        origin: 'selection',
        sourceUrl: 'https://example.com/a'
      })
    ).toBe(true)
  })

  it('auto_extract 本条不预留', () => {
    expect(
      shouldReserveExtractedBadgeSlot({
        origin: 'auto_extract',
        sourceUrl: 'https://example.com/a'
      })
    ).toBe(false)
  })

  it('无 sourceUrl 不预留', () => {
    expect(
      shouldReserveExtractedBadgeSlot({
        origin: 'selection',
        sourceUrl: undefined
      })
    ).toBe(false)
  })
})
