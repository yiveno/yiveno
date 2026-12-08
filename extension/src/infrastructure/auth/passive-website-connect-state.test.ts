import { beforeEach, describe, expect, it, vi } from 'vitest'

const { readChromeStorageSessionMock, writeChromeStorageSessionMock } = vi.hoisted(() => ({
  readChromeStorageSessionMock: vi.fn(),
  writeChromeStorageSessionMock: vi.fn()
}))

vi.mock('@/infrastructure/storage/chrome-storage-session', () => ({
  readChromeStorageSession: (...args: unknown[]) => readChromeStorageSessionMock(...args),
  writeChromeStorageSession: (...args: unknown[]) => writeChromeStorageSessionMock(...args)
}))

import {
  PASSIVE_CONNECT_FAILURE_COOLDOWN_MS,
  PASSIVE_CONNECT_STARTED_TTL_MS,
  PASSIVE_WEBSITE_CONNECT_ATTEMPT_KEY,
  buildPassiveConnectPairKey,
  readPassiveWebsiteConnectAttempt,
  shouldSkipPassiveConnectAttempt,
  writePassiveWebsiteConnectAttempt,
  type PassiveWebsiteConnectAttempt
} from '@/infrastructure/auth/passive-website-connect-state'

describe('buildPassiveConnectPairKey', () => {
  it('websiteUserId 为空时后缀为 probe', () => {
    expect(buildPassiveConnectPairKey('anon-1', '')).toBe('anon-1|probe')
    expect(buildPassiveConnectPairKey('  anon-1  ', '  ')).toBe('anon-1|probe')
  })

  it('websiteUserId 非空时直接拼接', () => {
    expect(buildPassiveConnectPairKey('anon-1', 'web-user')).toBe('anon-1|web-user')
  })
})

describe('shouldSkipPassiveConnectAttempt', () => {
  const pairKey = 'anon|web'
  const base: PassiveWebsiteConnectAttempt = {
    pairKey,
    at: 1_000_000,
    outcome: 'started'
  }

  it('attempt 为 null 不跳', () => {
    expect(shouldSkipPassiveConnectAttempt(null, pairKey, 1_000_000)).toBe(false)
  })

  it('pairKey 不一致不跳', () => {
    expect(shouldSkipPassiveConnectAttempt(base, 'other|key', 1_000_010)).toBe(false)
  })

  it('started 59 秒内跳', () => {
    expect(
      shouldSkipPassiveConnectAttempt(base, pairKey, base.at + PASSIVE_CONNECT_STARTED_TTL_MS - 1)
    ).toBe(true)
  })

  it('started 60 秒后不跳', () => {
    expect(
      shouldSkipPassiveConnectAttempt(base, pairKey, base.at + PASSIVE_CONNECT_STARTED_TTL_MS)
    ).toBe(false)
  })

  it('failed 5 分钟内跳', () => {
    const failed: PassiveWebsiteConnectAttempt = { ...base, outcome: 'failed' }
    expect(
      shouldSkipPassiveConnectAttempt(
        failed,
        pairKey,
        failed.at + PASSIVE_CONNECT_FAILURE_COOLDOWN_MS - 1
      )
    ).toBe(true)
  })

  it('failed 5 分钟后不跳', () => {
    const failed: PassiveWebsiteConnectAttempt = { ...base, outcome: 'failed' }
    expect(
      shouldSkipPassiveConnectAttempt(
        failed,
        pairKey,
        failed.at + PASSIVE_CONNECT_FAILURE_COOLDOWN_MS
      )
    ).toBe(false)
  })

  it('mismatch 同 pairKey 跳', () => {
    const mismatch: PassiveWebsiteConnectAttempt = { ...base, outcome: 'mismatch' }
    expect(shouldSkipPassiveConnectAttempt(mismatch, pairKey, base.at + 86_400_000)).toBe(true)
  })

  it('probe mismatch 冷却内跳', () => {
    const probeKey = 'anon|probe'
    const mismatch: PassiveWebsiteConnectAttempt = {
      pairKey: probeKey,
      at: 1_000_000,
      outcome: 'mismatch'
    }
    expect(
      shouldSkipPassiveConnectAttempt(
        mismatch,
        probeKey,
        mismatch.at + PASSIVE_CONNECT_FAILURE_COOLDOWN_MS - 1
      )
    ).toBe(true)
  })

  it('probe mismatch 冷却后不跳', () => {
    const probeKey = 'anon|probe'
    const mismatch: PassiveWebsiteConnectAttempt = {
      pairKey: probeKey,
      at: 1_000_000,
      outcome: 'mismatch'
    }
    expect(
      shouldSkipPassiveConnectAttempt(
        mismatch,
        probeKey,
        mismatch.at + PASSIVE_CONNECT_FAILURE_COOLDOWN_MS
      )
    ).toBe(false)
  })

  it('ok 不跳', () => {
    const ok: PassiveWebsiteConnectAttempt = { ...base, outcome: 'ok' }
    expect(shouldSkipPassiveConnectAttempt(ok, pairKey, base.at + 1)).toBe(false)
  })
})

describe('read/writePassiveWebsiteConnectAttempt', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('read 透传 key 与 schema；损坏数据经底层校验返回 null', async () => {
    readChromeStorageSessionMock.mockResolvedValueOnce({
      pairKey: 'anon|web',
      at: 1,
      outcome: 'ok'
    } satisfies PassiveWebsiteConnectAttempt)
    await expect(readPassiveWebsiteConnectAttempt()).resolves.toEqual({
      pairKey: 'anon|web',
      at: 1,
      outcome: 'ok'
    })
    expect(readChromeStorageSessionMock).toHaveBeenCalledWith(
      PASSIVE_WEBSITE_CONNECT_ATTEMPT_KEY,
      expect.objectContaining({ safeParse: expect.any(Function) })
    )

    // 底层 chrome-storage-session 对损坏数据返回 null；本层透传
    readChromeStorageSessionMock.mockResolvedValueOnce(null)
    await expect(readPassiveWebsiteConnectAttempt()).resolves.toBeNull()
  })

  it('write 透传 key 与 attempt', async () => {
    const attempt: PassiveWebsiteConnectAttempt = {
      pairKey: 'anon|web',
      at: 42,
      outcome: 'started'
    }
    writeChromeStorageSessionMock.mockResolvedValueOnce(undefined)
    await writePassiveWebsiteConnectAttempt(attempt)
    expect(writeChromeStorageSessionMock).toHaveBeenCalledWith(
      PASSIVE_WEBSITE_CONNECT_ATTEMPT_KEY,
      attempt
    )
  })
})
