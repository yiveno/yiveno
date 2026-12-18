/**
 * DEV SANE 融合判定记录：行为测（不记 clue；可区分 A1 与 A0；可证 UI 接受/丢弃）。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.stubEnv('DEV', true)

import {
  getLastSaneFusionDevDecision,
  recordSaneFusionDevDecision,
  resetSaneFusionDevDecisionForTests
} from '@/infrastructure/debug/sane-fusion-dev-decision-store'

describe('sane-fusion-dev-decision-store', () => {
  beforeEach(async () => {
    await resetSaneFusionDevDecisionForTests()
  })

  it('记录触发 + A1 选中数 + 接受，可读回且无 clue 字段', async () => {
    await recordSaneFusionDevDecision({
      triggered: true,
      triggerReason: 'weak_outcome',
      status: 'pending',
      mode: null,
      a1SelectedCount: null,
      rankedCountAfter: 2,
      latencyMs: null,
      fallbackReason: null,
      keywordLeaderProtected: false,
      uiPush: 'awaiting'
    })
    await recordSaneFusionDevDecision({
      status: 'applied',
      mode: 'fuse',
      a1SelectedCount: 3,
      rankedCountAfter: 5,
      latencyMs: 420,
      uiPush: 'accepted'
    })
    const last = await getLastSaneFusionDevDecision()
    expect(last).toMatchObject({
      triggered: true,
      triggerReason: 'weak_outcome',
      status: 'applied',
      mode: 'fuse',
      a1SelectedCount: 3,
      rankedCountAfter: 5,
      latencyMs: 420,
      uiPush: 'accepted'
    })
    expect(last).not.toHaveProperty('clue')
    expect(last).not.toHaveProperty('query')
  })

  it('未触发 A0 直出：triggered=false + uiPush=not_applicable', async () => {
    await recordSaneFusionDevDecision({
      triggered: false,
      triggerReason: 'strong_top_pick',
      status: 'skipped',
      mode: 'a0_only',
      a1SelectedCount: null,
      rankedCountAfter: 5,
      latencyMs: null,
      fallbackReason: 'strong_top_pick',
      keywordLeaderProtected: false,
      uiPush: 'not_applicable'
    })
    const last = await getLastSaneFusionDevDecision()
    expect(last?.triggered).toBe(false)
    expect(last?.status).toBe('skipped')
    expect(last?.uiPush).toBe('not_applicable')
    expect(last?.a1SelectedCount).toBeNull()
  })

  it('守卫丢弃与无 pending 轮可区分', async () => {
    await recordSaneFusionDevDecision({
      triggered: true,
      triggerReason: 'retrieval_empty',
      status: 'applied',
      mode: 'fuse',
      uiPush: 'awaiting',
      keywordLeaderProtected: false
    })
    await recordSaneFusionDevDecision({ uiPush: 'discarded_guard' })
    expect((await getLastSaneFusionDevDecision())?.uiPush).toBe('discarded_guard')

    await recordSaneFusionDevDecision({ uiPush: 'discarded_no_pending_turn' })
    expect((await getLastSaneFusionDevDecision())?.uiPush).toBe('discarded_no_pending_turn')
  })
})
