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
})
