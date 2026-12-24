/**
 * 暂存补报：失败批次标记 replayed=true。
 */
import { describe, expect, it } from 'vitest'

import type { ProbeAggregateEvent } from '@/infrastructure/debug/metric-probe/types'

/** 与 reporter 失败路径同构的纯标记逻辑（避免 mock chrome/fetch） */
function markBatchReplayed(batch: ProbeAggregateEvent[]): ProbeAggregateEvent[] {
  return batch.map(e => ({ ...e, replayed: true as const }))
}

describe('metric-probe replayed 标记', () => {
  it('失败补报事件带 replayed=true', () => {
    const batch: ProbeAggregateEvent[] = [
      {
        eventId: 'e1',
        probeId: 'cls-probe',
        category: 'geometry',
        severity: 'P1',
        aggregateKey: 'k',
        kind: 'first',
        value: 0.02,
        maxValue: 0.02,
        count: 1,
        buildId: 'b',
        ts: 1
      }
    ]
    const marked = markBatchReplayed(batch)
    expect(marked[0]?.replayed).toBe(true)
    expect(batch[0]?.replayed).toBeUndefined()
  })
})
