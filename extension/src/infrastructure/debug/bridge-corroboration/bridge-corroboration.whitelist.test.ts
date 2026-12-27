/**
 * bridge-corroboration 白名单：丢弃词集 / clue；只留聚合计数。
 */
import { describe, expect, it } from 'vitest'

import { BRIDGE_CORROBORATION_PROBE_ID } from '@/infrastructure/debug/bridge-corroboration/emit-bridge-corroboration-sample'
import { whitelistProbeSample } from '@/infrastructure/debug/metric-probe/whitelist'

describe('bridge-corroboration 白名单', () => {
  it('丢弃 bridgeTerms / contentTerms / clue / 标题 / URL；只留计数', () => {
    const r = whitelistProbeSample({
      probeId: BRIDGE_CORROBORATION_PROBE_ID,
      value: 2,
      bridgeTermCount: 5,
      sameLanguageBridgeCount: 2,
      contentHitZeroCount: 3,
      contentHitPositiveCount: 1,
      bridgeHitZeroCount: 2,
      bridgeHitOneCount: 1,
      bridgeHitTwoPlusCount: 1,
      corroboratedDeliveryCount: 0,
      pureSemanticDeliveryCount: 1,
      strongCount: 1,
      candidateCount: 4,
      bridgeTerms: ['线性代数', 'algebra'],
      contentTerms: ['数学'],
      clue: '找个讲数学的视频看看',
      clueEmbeddingText: '数学 线性代数 algebra',
      title: '辩证法导论',
      url: 'https://example.com/private',
      note: 'user-note',
      accountId: 'acc_xxx',
      gateOutcome: 'drop_low_cos_no_channel',
      rawIntent: 'recall'
    })
    expect(r.ok).toBe(true)
    if (!r.ok) {
      return
    }
    expect(r.droppedFieldCount).toBeGreaterThanOrEqual(8)
    expect(r.sample.bridgeTermCount).toBe(5)
    expect(r.sample.sameLanguageBridgeCount).toBe(2)
    expect(r.sample.pureSemanticDeliveryCount).toBe(1)
    const json = JSON.stringify(r.sample)
    expect(json).not.toContain('线性代数')
    expect(json).not.toContain('数学')
    expect(json).not.toContain('找个讲数学')
    expect(json).not.toContain('辩证法')
    expect(json).not.toContain('example.com')
    expect(json).not.toContain('user-note')
    expect(json).not.toContain('acc_xxx')
    expect(json).not.toContain('clueEmbeddingText')
    expect(json).not.toContain('drop_low_cos_no_channel')
    expect(r.sample).not.toHaveProperty('bridgeTerms')
    expect(r.sample).not.toHaveProperty('contentTerms')
    expect(r.sample).not.toHaveProperty('clue')
    expect(r.sample).not.toHaveProperty('clueEmbeddingText')
    expect(r.sample).not.toHaveProperty('gateOutcome')
  })
})
