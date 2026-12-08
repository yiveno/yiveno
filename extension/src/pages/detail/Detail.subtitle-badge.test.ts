/**
 * Detail：副标题按来源分支 + 提炼徽章槽位预留（源码契约）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const source = readFileSync(resolve(import.meta.dirname, 'Detail.vue'), 'utf8')

describe('Detail 副标题 / 徽章槽位契约', () => {
  it('副标题走 resolveDetailSubtitleKey，不写死 detail_subtitle', () => {
    expect(source).toContain('resolveDetailSubtitleKey')
    expect(source).toContain('detailSubtitleKey')
    expect(source).toMatch(/v-if="detailSubtitleKey"/)
    expect(source).toContain('t(detailSubtitleKey)')
  })

  it('提炼徽章包在预留槽 detail-extracted-badge-slot 内', () => {
    expect(source).toContain('reserveExtractedBadgeSlot')
    expect(source).toContain('shouldReserveExtractedBadgeSlot')
    expect(source).toContain('detail-extracted-badge-slot')
    expect(source).toMatch(/\.detail-extracted-badge-slot\s*\{[^}]*min-width/s)
  })
})
