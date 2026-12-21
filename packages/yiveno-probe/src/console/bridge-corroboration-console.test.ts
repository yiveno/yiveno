/**
 * bridge 佐证判定 Console 读取：含/缺 poolSourceCounts。
 */

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  BRIDGE_CORROBORATION_STORAGE_KEY,
  readBridgeCorroborationConsoleState
} from './bridge-corroboration-console'

const SAMPLE_COUNTS = {
  keywordBookmarkCount: 2,
  keywordExcerptCount: 1,
  semanticBookmarkCount: 3,
  semanticExcerptCount: 0,
  otherBookmarkCount: 1,
  otherExcerptCount: 4
} as const

function installSessionGet(value: unknown): void {
  const get = vi.fn(async () => ({ [BRIDGE_CORROBORATION_STORAGE_KEY]: value }))
  ;(globalThis as { chrome?: unknown }).chrome = {
    storage: { session: { get } }
  }
}

afterEach(() => {
  delete (globalThis as { chrome?: unknown }).chrome
})

describe('readBridgeCorroborationConsoleState · poolSourceCounts', () => {
  it('有六项计数时写入 state.poolSourceCounts', async () => {
    installSessionGet({
      at: '2026-12-20T00:00:00.000Z',
      contentTerms: ['a'],
      bridgeTerms: ['b'],
      candidates: [],
      poolSourceCounts: SAMPLE_COUNTS
    })
    const state = await readBridgeCorroborationConsoleState()
    expect(state.poolSourceCounts).toEqual(SAMPLE_COUNTS)
  })

  it('缺 poolSourceCounts 时不挂该字段（UI 整行不渲染）', async () => {
    installSessionGet({
      at: '2026-12-20T00:00:00.000Z',
      contentTerms: ['a'],
      bridgeTerms: ['b'],
      candidates: []
    })
    const state = await readBridgeCorroborationConsoleState()
    expect(state.poolSourceCounts).toBeUndefined()
    expect('poolSourceCounts' in state).toBe(false)
  })

  it('残缺计数字段视为无数据', async () => {
    installSessionGet({
      at: '2026-12-20T00:00:00.000Z',
      contentTerms: [],
      bridgeTerms: [],
      candidates: [],
      poolSourceCounts: { keywordBookmarkCount: 1 }
    })
    const state = await readBridgeCorroborationConsoleState()
    expect(state.poolSourceCounts).toBeUndefined()
  })

  it('有 itemsSource / 语义 cos 全表时写入 state', async () => {
    installSessionGet({
      at: '2026-12-20T00:00:00.000Z',
      contentTerms: [],
      bridgeTerms: [],
      candidates: [],
      itemsSource: 'scan',
      itemsTotal: 2,
      itemsBookmarkCount: 1,
      itemsExcerptCount: 1,
      itemsBookmarkTitles: ['目标书签'],
      itemsBookmarkTitlesTruncated: 0,
      semanticCosTable: {
        rows: [{ title: '目标书签', cosine: 0.42, inSemanticPool: false }],
        truncated: 0
      }
    })
    const state = await readBridgeCorroborationConsoleState()
    expect(state.itemsSource).toBe('scan')
    expect(state.itemsTotal).toBe(2)
    expect(state.itemsBookmarkTitles).toEqual(['目标书签'])
    expect(state.semanticCosTable?.rows[0]?.cosine).toBe(0.42)
  })

  it('缺 items / cos 新字段时不挂该行（UI 不崩）', async () => {
    installSessionGet({
      at: '2026-12-20T00:00:00.000Z',
      contentTerms: ['a'],
      bridgeTerms: ['b'],
      candidates: []
    })
    const state = await readBridgeCorroborationConsoleState()
    expect(state.itemsSource).toBeUndefined()
    expect(state.semanticCosTable).toBeUndefined()
    expect('itemsBookmarkTitles' in state).toBe(false)
  })

  it('有 hybridAbortReason / cos 分布时写入 state', async () => {
    installSessionGet({
      at: '2026-12-21T00:00:00.000Z',
      contentTerms: [],
      bridgeTerms: [],
      candidates: [],
      hybridAbortReason: 'pool_empty',
      queryEmbedDetail: 'circuit_open',
      semanticCosSummary: {
        maxCosine: 0.21,
        aboveMinCount: 0,
        embeddedPoolSize: 4,
        minSimilarity: 0.28
      }
    })
    const state = await readBridgeCorroborationConsoleState()
    expect(state.hybridAbortReason).toBe('pool_empty')
    expect(state.queryEmbedDetail).toBe('circuit_open')
    expect(state.semanticCosSummary?.maxCosine).toBe(0.21)
    expect(state.semanticCosSummary?.aboveMinCount).toBe(0)
  })
})
