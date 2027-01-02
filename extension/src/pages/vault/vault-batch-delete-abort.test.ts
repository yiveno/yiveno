/**
 * 批删中止：2 万形态中途中止 → 剩余完好；续删后全集净；失败与中止分计。
 */
import { describe, expect, it } from 'vitest'

import {
  runVaultBatchDeleteChunkLoop,
  shouldEnterVaultBatchDeleteAbortedState,
  stackVaultBatchDeleteResumeProgress,
  vaultBatchDeleteRemainingCount
} from '@/pages/vault/vault-batch-delete-abort'

describe('vault-batch-delete-abort', () => {
  it('剩余数与中止态门', () => {
    expect(vaultBatchDeleteRemainingCount(1200, 20_000)).toBe(18_800)
    expect(vaultBatchDeleteRemainingCount(20_000, 20_000)).toBe(0)
    expect(shouldEnterVaultBatchDeleteAbortedState({ aborted: true, remaining: 18_800 })).toBe(true)
    expect(shouldEnterVaultBatchDeleteAbortedState({ aborted: true, remaining: 0 })).toBe(false)
    expect(shouldEnterVaultBatchDeleteAbortedState({ aborted: false, remaining: 100 })).toBe(false)
  })

  it('续删进度叠算：分母保持原总数，分子从已删续，失败与中止分计', () => {
    const stacked = stackVaultBatchDeleteResumeProgress({
      baseDone: 1200,
      baseFail: 3,
      originalTotal: 20_000,
      runDone: 400,
      runFail: 1
    })
    expect(stacked.total).toBe(20_000)
    expect(stacked.done).toBe(1600)
    expect(stacked.failCount).toBe(4)
  })

  it('2 万条形态：删到中途中止 → 剩余可续；再跑净', async () => {
    const total = 20_000
    const chunkSize = 200
    const live = { remaining: total }
    const ac = new AbortController()

    const first = await runVaultBatchDeleteChunkLoop({
      total,
      chunkSize,
      signal: ac.signal,
      deleteChunk: async ({ limit }) => {
        const scanned = Math.min(limit, live.remaining)
        live.remaining -= scanned
        // 删满 1200 后中止（6 块）
        if (total - live.remaining >= 1200) {
          ac.abort()
        }
        return { scanned }
      }
    })

    expect(first.aborted).toBe(true)
    expect(first.done).toBe(1200)
    expect(first.remaining).toBe(18_800)
    expect(live.remaining).toBe(18_800)

    const resume = await runVaultBatchDeleteChunkLoop({
      total,
      chunkSize,
      signal: new AbortController().signal,
      startDone: first.done,
      deleteChunk: async ({ limit }) => {
        const scanned = Math.min(limit, live.remaining)
        live.remaining -= scanned
        return { scanned }
      }
    })

    expect(resume.aborted).toBe(false)
    expect(resume.done).toBe(20_000)
    expect(resume.remaining).toBe(0)
    expect(live.remaining).toBe(0)
  })
})
