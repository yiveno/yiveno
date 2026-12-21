/**
 * DEV bridge 佐证判定记录：结构含 bridgeTerms / 计数；禁止 clue 字段。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.stubEnv('DEV', true)

import {
  getLastBridgeCorroborationDevDecision,
  recordBridgeCorroborationDevDecision,
  resetBridgeCorroborationDevDecisionForTests
} from '@/infrastructure/debug/bridge-corroboration-dev-decision-store'

describe('bridge-corroboration-dev-decision-store', () => {
  beforeEach(async () => {
    await resetBridgeCorroborationDevDecisionForTests()
  })

  it('记录 bridgeTerms / contentTerms / 候选计数；可读回且无 clue', async () => {
    await recordBridgeCorroborationDevDecision({
      contentTerms: ['数学'],
      bridgeTerms: ['线性代数', 'algebra'],
      candidates: [
        {
          title: '线性代数导论',
          contentHitCount: 0,
          bridgeHitCount: 1,
          strongSemantic: false,
          corroborated: false,
          deliveryPath: 'none',
          cosine: 0.4289
        },
        {
          title: '辩证法导论',
          contentHitCount: 0,
          bridgeHitCount: 0,
          strongSemantic: true,
          corroborated: false,
          deliveryPath: 'pure-semantic',
          cosine: 0.5824
        }
      ]
    })
    const last = await getLastBridgeCorroborationDevDecision()
    expect(last).not.toBeNull()
    expect(last?.bridgeTerms).toEqual(['线性代数', 'algebra'])
    expect(last?.contentTerms).toEqual(['数学'])
    expect(last?.candidates).toHaveLength(2)
    expect(last?.candidates[0]?.bridgeHitCount).toBe(1)
    expect(last?.candidates[1]?.deliveryPath).toBe('pure-semantic')
    expect(last).not.toHaveProperty('clue')
    expect(last).not.toHaveProperty('query')
    expect(last).not.toHaveProperty('url')
  })

  it('空 bridgeTerms 显式空数组不崩', async () => {
    await recordBridgeCorroborationDevDecision({
      contentTerms: [],
      bridgeTerms: [],
      candidates: []
    })
    const last = await getLastBridgeCorroborationDevDecision()
    expect(last?.bridgeTerms).toEqual([])
    expect(last?.contentTerms).toEqual([])
    expect(last?.candidates).toEqual([])
  })

  it('误带 clue 字段时拒绝写入', async () => {
    await recordBridgeCorroborationDevDecision({
      contentTerms: ['数学'],
      bridgeTerms: ['algebra'],
      candidates: []
    })
    const before = await getLastBridgeCorroborationDevDecision()
    await recordBridgeCorroborationDevDecision({
      contentTerms: ['x'],
      bridgeTerms: ['y'],
      candidates: [],
      // @ts-expect-error 故意污染
      clue: 'MUST_NOT_STORE'
    })
    const after = await getLastBridgeCorroborationDevDecision()
    expect(after?.contentTerms).toEqual(before?.contentTerms)
    expect(JSON.stringify(after)).not.toContain('MUST_NOT_STORE')
  })

  it('记录 itemsSource / 书签标题清单 / 语义 cos 全表并可读回', async () => {
    await recordBridgeCorroborationDevDecision({
      contentTerms: [],
      bridgeTerms: [],
      candidates: [],
      itemsSource: 'inverted',
      itemsTotal: 3,
      itemsBookmarkCount: 2,
      itemsExcerptCount: 1,
      itemsBookmarkTitles: ['A', 'B'],
      itemsBookmarkTitlesTruncated: 0,
      semanticCosTable: {
        rows: [
          { title: 'A', cosine: 0.8, inSemanticPool: true },
          { title: 'B', cosine: 0.1, inSemanticPool: false }
        ],
        truncated: 0
      }
    })
    const last = await getLastBridgeCorroborationDevDecision()
    expect(last?.itemsSource).toBe('inverted')
    expect(last?.itemsTotal).toBe(3)
    expect(last?.itemsBookmarkCount).toBe(2)
    expect(last?.itemsExcerptCount).toBe(1)
    expect(last?.itemsBookmarkTitles).toEqual(['A', 'B'])
    expect(last?.itemsBookmarkTitlesTruncated).toBe(0)
    expect(last?.semanticCosTable?.rows).toHaveLength(2)
    expect(last?.semanticCosTable?.rows[0]?.inSemanticPool).toBe(true)
  })

  it('旧记录无新字段时仍可读（不挂字段）', async () => {
    await recordBridgeCorroborationDevDecision({
      contentTerms: ['a'],
      bridgeTerms: [],
      candidates: []
    })
    const last = await getLastBridgeCorroborationDevDecision()
    expect(last?.itemsSource).toBeUndefined()
    expect(last?.itemsTotal).toBeUndefined()
    expect(last?.semanticCosTable).toBeUndefined()
    expect(last?.itemsBookmarkTitles).toBeUndefined()
  })

  it('mergeHybridObservation：关键词写入保留同轮 hybrid 早退 cos/原因', async () => {
    await recordBridgeCorroborationDevDecision({
      contentTerms: ['hybrid'],
      bridgeTerms: [],
      candidates: [],
      hybridAbortReason: 'pool_empty',
      semanticCosSummary: {
        maxCosine: 0.11,
        aboveMinCount: 0,
        embeddedPoolSize: 2,
        minSimilarity: 0.28
      },
      semanticCosTable: {
        rows: [{ title: '目标', cosine: 0.11, inSemanticPool: false }],
        truncated: 0
      }
    })
    await recordBridgeCorroborationDevDecision({
      contentTerms: ['keyword'],
      bridgeTerms: ['b'],
      candidates: [],
      mergeHybridObservation: true
    })
    const last = await getLastBridgeCorroborationDevDecision()
    expect(last?.contentTerms).toEqual(['keyword'])
    expect(last?.hybridAbortReason).toBe('pool_empty')
    expect(last?.semanticCosTable?.rows[0]?.cosine).toBe(0.11)
    expect(last?.semanticCosSummary?.maxCosine).toBe(0.11)
  })

  it('默认 replace：无 merge 时不保留上一轮 hybrid 早退字段', async () => {
    await recordBridgeCorroborationDevDecision({
      contentTerms: ['hybrid'],
      bridgeTerms: [],
      candidates: [],
      hybridAbortReason: 'no_token'
    })
    await recordBridgeCorroborationDevDecision({
      contentTerms: ['fresh'],
      bridgeTerms: [],
      candidates: []
    })
    const last = await getLastBridgeCorroborationDevDecision()
    expect(last?.contentTerms).toEqual(['fresh'])
    expect(last?.hybridAbortReason).toBeUndefined()
  })
})
