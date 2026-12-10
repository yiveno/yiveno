/**
 * 云同步 fetch：30s AbortSignal.timeout；超时走既有 timeout 归因。
 */

import { afterEach, describe, expect, it, vi } from 'vitest'

import type { FetchFailureError } from '@/infrastructure/logging/fetch-failure'
import {
  fetchRemoteSyncStatus,
  MEMORY_SYNC_FETCH_TIMEOUT_MS
} from '@/infrastructure/messaging/memory-sync-api-client'

describe('memory-sync-api-client 超时', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('MEMORY_SYNC_FETCH_TIMEOUT_MS = 30s', () => {
    expect(MEMORY_SYNC_FETCH_TIMEOUT_MS).toBe(30_000)
  })

  it('fetch 超时 → FetchFailureError failureKind=timeout', async () => {
    const timeoutError = new DOMException(
      'The operation was aborted due to timeout',
      'TimeoutError'
    )
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        expect(init?.signal).toBeInstanceOf(AbortSignal)
        throw timeoutError
      })
    )

    await expect(fetchRemoteSyncStatus('ydt_test_token')).rejects.toMatchObject({
      failureKind: 'timeout'
    } satisfies Partial<FetchFailureError>)
  })
})
