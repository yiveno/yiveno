/**
 * record-outcome 串行锁：并发写入样本不丢。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { handleLinkFailureRateOutcome } from '@/infrastructure/debug/link-failure-rate/record-outcome'
import { LINK_FAILURE_RATE_STORAGE_KEY } from '@/infrastructure/debug/metric-probe/storage-keys'
import { createEmptyLinkFailureRateState } from '@/infrastructure/debug/link-failure-rate/types'

describe('handleLinkFailureRateOutcome 串行锁', () => {
  let store: Record<string, unknown>

  beforeEach(() => {
    store = {
      [LINK_FAILURE_RATE_STORAGE_KEY]: createEmptyLinkFailureRateState()
    }
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: vi.fn(async (key: string) => {
            // 人为延迟放大 RMW 竞态窗口
            await new Promise(r => setTimeout(r, 5))
            return { [key]: store[key] }
          }),
          set: vi.fn(async (bag: Record<string, unknown>) => {
            await new Promise(r => setTimeout(r, 5))
            Object.assign(store, bag)
          })
        }
      }
    })
    vi.stubEnv('DEV', true)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })

  it('并发 8 次成功写入 → 窗内样本数 = 8（不丢）', async () => {
    const writes = Array.from({ length: 8 }, (_, i) =>
      handleLinkFailureRateOutcome({
        link: 'hosted-understand',
        ok: true,
        online: true,
        host: 'example.com'
      }).then(() => i)
    )
    await Promise.all(writes)

    const root = store[LINK_FAILURE_RATE_STORAGE_KEY] as {
      links: { 'hosted-understand'?: { samples: unknown[] } }
    }
    expect(root.links['hosted-understand']?.samples).toHaveLength(8)
  })
})
