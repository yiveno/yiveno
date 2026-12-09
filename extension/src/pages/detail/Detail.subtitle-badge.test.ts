/**
 * Detail：副标题按来源分支 + 提炼徽章槽位预留（源码契约）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const source = readFileSync(resolve(import.meta.dirname, 'Detail.vue'), 'utf8')

describe('Detail 副标题 / 徽章槽位契约', () => {
  it('副标题走 resolveDetailSubtitleKey，定高槽常驻不 v-if 卸载整段', () => {
    expect(source).toContain('resolveDetailSubtitleKey')
    expect(source).toContain('detailSubtitleKey')
    expect(source).toContain('detail-subtitle--slot')
    // 禁止整段 <p v-if> 卸载；槽内 span v-if 填充允许
    expect(source).not.toMatch(/<p[^>]*v-if="detailSubtitleKey"/)
    expect(source).toContain('t(detailSubtitleKey)')
  })

  it('提炼徽章包在预留槽 detail-extracted-badge-slot 内', () => {
    expect(source).toContain('reserveExtractedBadgeSlot')
    expect(source).toContain('shouldReserveExtractedBadgeSlot')
    expect(source).toContain('detail-extracted-badge-slot')
    expect(source).toMatch(/\.detail-extracted-badge-slot\s*\{[^}]*min-width/s)
  })
})
