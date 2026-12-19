/**
 * 对齐段进度：开段 total、检查点推进、失败不跳满（引擎计数字段；呈现层已无 meter）。
 */
import { describe, expect, it } from 'vitest'

import { clampAlignProcessed, resolveAlignOpenTotal } from '@/core/identity/sync-align-progress'

describe('resolveAlignOpenTotal', () => {
  it('align_merge 开段即并集上界且 total>0（小库亦可见）', () => {
    expect(
      resolveAlignOpenTotal({
        branch: 'align_merge',
        localCount: 30,
        remoteCount: 20
      })
    ).toBe(50)
    expect(
      resolveAlignOpenTotal({
        branch: 'align_merge',
        localCount: 1,
        remoteCount: 1
      })
    ).toBe(2)
  })

  it('align_local / align_remote：并集退化为单侧', () => {
    expect(resolveAlignOpenTotal({ branch: 'align_local', localCount: 42, remoteCount: 0 })).toBe(
      42
    )
    expect(resolveAlignOpenTotal({ branch: 'align_remote', localCount: 0, remoteCount: 17 })).toBe(
      17
    )
  })
})

describe('align 检查点计数字段', () => {
  it('开段：processed=0 且 total>0', () => {
    const total = resolveAlignOpenTotal({
      branch: 'align_merge',
      localCount: 30,
      remoteCount: 20
    })
    expect(total).toBe(50)
    expect(clampAlignProcessed(0, total)).toBe(0)
  })

  it('检查点推进：pull → merge → 写回满格；中间分子只升不估', () => {
    const total = 50
    const afterPull = clampAlignProcessed(20, total)
    expect(afterPull).toBe(20)

    const afterMerge = clampAlignProcessed(40, total)
    expect(afterMerge).toBe(40)
    expect(afterMerge).toBeGreaterThan(afterPull)

    const afterWrite = clampAlignProcessed(total, total)
    expect(afterWrite).toBe(50)
  })

  it('失败停在真实位置：不跳满格', () => {
    const total = resolveAlignOpenTotal({
      branch: 'align_merge',
      localCount: 30,
      remoteCount: 20
    })
    const stuck = clampAlignProcessed(20, total)
    expect(stuck).toBe(20)
    expect(stuck).toBeLessThan(total)
  })
})
