/**
 * 增量段开段 / 延续 / bootstrap 计数字段（呈现层已无 meter）。
 */
import { describe, expect, it } from 'vitest'

import {
  clampAlignProcessed,
  resolveSegmentBootstrapCounts,
  resolveSegmentOpenCounts
} from '@/core/identity/sync-align-progress'

describe('resolveSegmentOpenCounts', () => {
  it('已知待拉/待推条数 → 0/total', () => {
    expect(
      resolveSegmentOpenCounts({
        knownTotal: 12,
        previousTotal: 50,
        previousProcessed: 50
      })
    ).toEqual({ processed: 0, total: 12 })
  })

  it('开段不可知 → 延续上一段 total，processed 不回退', () => {
    expect(
      resolveSegmentOpenCounts({
        knownTotal: null,
        previousTotal: 40,
        previousProcessed: 28
      })
    ).toEqual({ processed: 28, total: 40 })
  })

  it('皆无 → null（不造假分母）', () => {
    expect(
      resolveSegmentOpenCounts({
        knownTotal: 0,
        previousTotal: undefined,
        previousProcessed: undefined
      })
    ).toBeNull()
  })
})

describe('增量 pull/push 计数字段契约', () => {
  it('pull 开段已知 remoteCount → processed=0 / total', () => {
    const open = resolveSegmentOpenCounts({
      knownTotal: 7,
      previousTotal: null,
      previousProcessed: null
    })
    expect(open).toEqual({ processed: 0, total: 7 })
  })

  it('pull 不可知但有上一段 → 延续分母', () => {
    const open = resolveSegmentOpenCounts({
      knownTotal: null,
      previousTotal: 50,
      previousProcessed: 50
    })
    expect(open).toEqual({ processed: 50, total: 50 })
  })

  it('点立即同步无上一段：bootstrap 1；写回检查点后满格', () => {
    const boot = resolveSegmentBootstrapCounts()
    expect(boot).toEqual({ processed: 0, total: 1 })

    const afterWrite = clampAlignProcessed(1, 1)
    expect(afterWrite).toBe(1)
  })

  it('push 空段须延续上一段计数（不得清空）', () => {
    const carried = resolveSegmentOpenCounts({
      knownTotal: null,
      previousTotal: 9,
      previousProcessed: 9
    })
    expect(carried).toEqual({ processed: 9, total: 9 })
  })
})
