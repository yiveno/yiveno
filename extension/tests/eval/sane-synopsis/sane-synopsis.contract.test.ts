/**
 * SANE synopsis 探针契约单测（零网络）：挂住 knip entry，并校验 synopsis 解析 / 抽样。
 */
import { describe, expect, it } from 'vitest'
import { SEED, EXPECTED_CASES, END_ISO } from './lib/pipeline'
import { itemTitle, queryAwareExcerpt } from './lib/item-fields'
// 挂住 Phase 0 入口，避免 knip 报 unused file（不执行 run）
import { run as runPhase0 } from './phase0/run-phase0'
import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'

describe('sane-synopsis contract', () => {
  it('pipeline 常量与 stage-removal 语料口径对齐', () => {
    expect(SEED).toBe(42)
    expect(EXPECTED_CASES).toBe(1040)
    expect(END_ISO).toBe('2026-11-28')
    expect(typeof runPhase0).toBe('function')
  })

  it('queryAwareExcerpt：重叠句优先，否则首句，截断 120', () => {
    const excerpt =
      'Unrelated opener. The retention policy for cloud recordings is 30 days. Trailing noise.'
    const hit = queryAwareExcerpt('cloud recording retention', excerpt, 120)
    expect(hit.toLowerCase()).toContain('retention')
    expect(hit.length).toBeLessThanOrEqual(120)
  })

  it('itemTitle 读 clues.title', () => {
    const item = createTextExcerptMemoryItem({
      ownerId: '00000000-0000-4000-8000-000000000001',
      sourceLocalProfileId: '00000000-0000-4000-8000-000000000002',
      payload: {
        selectedText: 'body text about retention policy',
        pageTitle: 'Page fallback'
      },
      clues: { title: 'Clues title wins' }
    })
    expect(itemTitle(item)).toBe('Clues title wins')
  })
})
