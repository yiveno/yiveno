import { describe, expect, it } from 'vitest'

import {
  recallHoverPreviewAnchorName,
  recallHoverPreviewElementId,
  RECALL_CARD_PREVIEW_HOVER_DELAY_MS
} from '@/pages/sidepanel/recall-card-hover-preview'

describe('recall-card-hover-preview 锚名 / 延迟常量', () => {
  it('延迟常量对齐设计标准 600ms', () => {
    expect(RECALL_CARD_PREVIEW_HOVER_DELAY_MS).toBe(600)
  })

  it('同卡 id → 稳定唯一 anchor-name / element id；异卡不撞名', () => {
    const a = recallHoverPreviewAnchorName('card/1')
    const b = recallHoverPreviewAnchorName('card/1')
    const c = recallHoverPreviewAnchorName('card/2')
    expect(a).toBe(b)
    expect(a).toMatch(/^--recall-hover-/)
    expect(a).not.toBe(c)
    expect(recallHoverPreviewElementId('card/1')).toMatch(/^recall-hover-preview-/)
    expect(recallHoverPreviewElementId('card/1')).not.toBe(recallHoverPreviewElementId('card/2'))
  })
})
