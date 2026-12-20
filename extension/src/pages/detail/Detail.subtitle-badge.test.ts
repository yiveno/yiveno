/**
 * Detail：提炼徽章缺项不占位（页头二级信息）；旧副标题定高槽已退役。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const source = readFileSync(resolve(import.meta.dirname, 'Detail.vue'), 'utf8')

describe('Detail 页头二级信息 / 徽章契约', () => {
  it('不再挂固定副标题槽 detail-subtitle--slot / resolveDetailSubtitleKey', () => {
    expect(source).not.toContain('resolveDetailSubtitleKey')
    expect(source).not.toContain('detailSubtitleKey')
    expect(source).not.toContain('detail-subtitle--slot')
  })

  it('提炼徽章仅有数据时出现在二级信息行，不预留空槽', () => {
    expect(source).toContain('showExtractedBadge')
    expect(source).toContain('detail-header-meta')
    expect(source).not.toContain('detail-extracted-badge-slot')
    expect(source).not.toContain('reserveExtractedBadgeSlot')
  })
})
