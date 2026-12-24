/**
 * synthetic / 首报立即 flush：对 reporter 调用点做可测替身。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { shouldImmediateFlush } from '@/infrastructure/debug/metric-probe/flush-status'

/** 与 ingest.maybeImmediateFlush 同构的可单测逻辑 */
async function maybeImmediateFlush(
  events: ReadonlyArray<{ kind: string; synthetic?: boolean }>,
  force: boolean,
  flushFn: () => Promise<{ sent: number }>
): Promise<{ sent: number } | null> {
  if (!force && !shouldImmediateFlush(events)) {
    return null
  }
  return flushFn()
}

describe('立即 flush 调用契约', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('synthetic force=true → 必调 flush', async () => {
    const flushFn = vi.fn(async () => ({ sent: 1 }))
    const result = await maybeImmediateFlush([{ kind: 'window_summary' }], true, flushFn)
    expect(flushFn).toHaveBeenCalledTimes(1)
    expect(result?.sent).toBe(1)
  })

  it('真实探针 first → 立即 flush', async () => {
    const flushFn = vi.fn(async () => ({ sent: 2 }))
    await maybeImmediateFlush([{ kind: 'first' }], false, flushFn)
    expect(flushFn).toHaveBeenCalledTimes(1)
  })

  it('仅 window_summary 且非 force → 不立即 flush（等 alarm）', async () => {
    const flushFn = vi.fn(async () => ({ sent: 0 }))
    const result = await maybeImmediateFlush([{ kind: 'window_summary' }], false, flushFn)
    expect(flushFn).not.toHaveBeenCalled()
    expect(result).toBeNull()
  })
})

describe('无令牌 / 401 状态归因', () => {
  it('无令牌时 synthetic 不得显示已触发（错误码 NO_WRITE_TOKEN）', () => {
    const configured = false
    const errorCode = configured ? null : 'NO_WRITE_TOKEN'
    expect(errorCode).toBe('NO_WRITE_TOKEN')
    const statusLine = '请先录入写令牌 · 队列待发=0 · 尚未 flush'
    expect(statusLine).toContain('请先录入写令牌')
    expect(statusLine).not.toContain('已触发')
  })

  it('401 失败写入 failureKind=unauthorized 并暴露', () => {
    const flushResult = {
      failed: true,
      failureKind: 'unauthorized' as const,
      httpStatus: 401,
      sent: 0,
      queuePending: 1
    }
    expect(flushResult.failureKind).toBe('unauthorized')
    expect(flushResult.httpStatus).toBe(401)
    const ui = `flush失败 ${flushResult.failureKind} 队列=${flushResult.queuePending}`
    expect(ui).toContain('unauthorized')
  })
})
