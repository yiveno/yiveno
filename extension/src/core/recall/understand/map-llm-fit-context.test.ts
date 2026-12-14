/**
 * fitContext 软槽：状态时间不误绑、情绪不进 content/exclude。
 */
import { describe, expect, it } from 'vitest'

import { mapLlmProposalToParsedClue } from '@/core/recall/understand/map-llm-proposal-to-parsed'

const NOW = Date.parse('2026-12-15T02:00:00+08:00')

describe('mapLlmProposalToParsedClue · fitContext', () => {
  it('fitContext 非空且 timeLabel 空 → 不词典覆写今天', () => {
    const parsed = mapLlmProposalToParsedClue(
      '今天心情很差给我找首歌听',
      {
        timeLabel: null,
        objectTypes: ['song'],
        contentTerms: ['mood', '差'],
        excludeContentTerms: [],
        fitContext: ['bad mood', 'comforting'],
        softAvoidContext: ['upbeat'],
        intent: 'recall'
      },
      NOW
    )
    expect(parsed.timeRange).toBeUndefined()
    expect(parsed.fitContext).toEqual(['bad mood', 'comforting'])
    expect(parsed.softAvoidContext).toEqual(['upbeat'])
    // fit 短语 token（mood）从 contentTerms 剥离；未入 fit 的残留由 prompt 约束
    expect(parsed.contentTerms).not.toContain('mood')
  })

  it('精确具名查找 fit 空 → 保留 contentTerms', () => {
    const parsed = mapLlmProposalToParsedClue(
      '周杰伦的晴天',
      {
        timeLabel: null,
        objectTypes: ['song'],
        contentTerms: ['jay', 'chou', 'qing', 'tian'],
        excludeContentTerms: [],
        fitContext: [],
        softAvoidContext: [],
        intent: 'recall'
      },
      NOW
    )
    expect(parsed.fitContext).toBeUndefined()
    expect(parsed.contentTerms.length).toBeGreaterThan(0)
  })

  it('模型显式 timeLabel 仍可接地', () => {
    const parsed = mapLlmProposalToParsedClue(
      '昨天存的那首歌今天心情不好也找它',
      {
        timeLabel: 'yesterday',
        objectTypes: ['song'],
        contentTerms: [],
        excludeContentTerms: [],
        fitContext: ['bad mood'],
        softAvoidContext: [],
        intent: 'recall'
      },
      NOW
    )
    expect(parsed.timeRange?.label).toBe('yesterday')
    expect(parsed.fitContext).toEqual(['bad mood'])
  })
})
