/**
 * 试用 trialtok 并发 commit：hosted/embed 交错 re-get 合并，互不抹账。
 */
import { describe, expect, test } from 'bun:test'
import type { Env } from '../../types/env'
import {
  commitTrialEmbedQuota,
  commitTrialHostedQuota,
  getTrialTokenRecord,
  putTrialTokenRecord,
  trialTokenKvKey,
  type TrialTokenRecord
} from './trial-token-kv'

function createKvMock(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial))
  let gate: Promise<void> = Promise.resolve()
  let releaseGate: (() => void) | null = null

  return {
    store,
    /** 下一次 put 前挂起，便于交错另一路径的 get/put */
    holdNextPut() {
      gate = new Promise<void>(resolve => {
        releaseGate = resolve
      })
    },
    releasePut() {
      releaseGate?.()
      releaseGate = null
      gate = Promise.resolve()
    },
    get: async (key: string) => store.get(key) ?? null,
    put: async (key: string, value: string) => {
      await gate
      store.set(key, value)
    }
  }
}

function createEnv(kv: ReturnType<typeof createKvMock>): Env {
  return { AI_USAGE_KV: kv as unknown as Env['AI_USAGE_KV'] } as unknown as Env
}

describe('commitTrial*Quota · re-get 合并', () => {
  test('交错 hosted+embed 落盘：两计数各 +1 不互抹', async () => {
    const token = `ytt_${'a'.repeat(64)}`
    const record: TrialTokenRecord = {
      installId: 'install-race',
      createdAt: '2026-01-01T00:00:00.000Z',
      hostedUsed: 2,
      embedUsed: 5
    }
    const kv = createKvMock({
      [trialTokenKvKey(token)]: JSON.stringify(record)
    })
    const env = createEnv(kv)

    // 旧路径：鉴权时拿到的陈旧快照（embed/hosted 都还是初始）
    const staleHosted: TrialTokenRecord = { ...record }
    const staleEmbed: TrialTokenRecord = { ...record }

    // embed 先写完 +1 → embedUsed=6
    await commitTrialEmbedQuota(env, token, staleEmbed)
    const afterEmbed = await getTrialTokenRecord(env, token)
    expect(afterEmbed?.embedUsed).toBe(6)
    expect(afterEmbed?.hostedUsed).toBe(2)

    // hosted 用鉴权陈旧 record（embedUsed 仍以为 5）commit；须 re-get 保留 6
    await commitTrialHostedQuota(env, token, staleHosted)
    const final = await getTrialTokenRecord(env, token)
    expect(final?.hostedUsed).toBe(3)
    expect(final?.embedUsed).toBe(6)
  })

  test('反向交错：hosted 先落盘后 embed 用陈旧 record 不抹 hosted', async () => {
    const token = `ytt_${'b'.repeat(64)}`
    const record: TrialTokenRecord = {
      installId: 'install-reverse',
      createdAt: '2026-01-01T00:00:00.000Z',
      hostedUsed: 0,
      embedUsed: 0
    }
    const kv = createKvMock({
      [trialTokenKvKey(token)]: JSON.stringify(record)
    })
    const env = createEnv(kv)
    const stale = { ...record }

    await commitTrialHostedQuota(env, token, stale)
    await commitTrialEmbedQuota(env, token, stale)
    const final = await getTrialTokenRecord(env, token)
    expect(final?.hostedUsed).toBe(1)
    expect(final?.embedUsed).toBe(1)
  })

  test('kv.put 失败 fail-open：仍返回递增快照', async () => {
    const token = `ytt_${'c'.repeat(64)}`
    const record: TrialTokenRecord = {
      installId: 'install-failopen',
      createdAt: '2026-01-01T00:00:00.000Z',
      hostedUsed: 1,
      embedUsed: 2
    }
    const store = new Map([[trialTokenKvKey(token), JSON.stringify(record)]])
    const kv = {
      get: async (key: string) => store.get(key) ?? null,
      put: async () => {
        throw new Error('kv_put_boom')
      }
    }
    const env = { AI_USAGE_KV: kv as unknown as Env['AI_USAGE_KV'] } as unknown as Env

    const committed = await commitTrialHostedQuota(env, token, record)
    expect(committed.snapshot.used).toBe(2)
    expect(committed.record.hostedUsed).toBe(2)
    expect(committed.record.embedUsed).toBe(2)
    // 底层 put 失败，store 未变
    expect(JSON.parse(store.get(trialTokenKvKey(token))!).hostedUsed).toBe(1)
  })

  test('commit 回包 record 两侧均为 re-get 合并后最新', async () => {
    const token = `ytt_${'e'.repeat(64)}`
    const record: TrialTokenRecord = {
      installId: 'install-response',
      createdAt: '2026-01-01T00:00:00.000Z',
      hostedUsed: 1,
      embedUsed: 4
    }
    const kv = createKvMock({
      [trialTokenKvKey(token)]: JSON.stringify(record)
    })
    const env = createEnv(kv)

    // 并发侧先把 embed +1
    await commitTrialEmbedQuota(env, token, { ...record })
    // hosted 用鉴权陈旧 record；回包 record.embedUsed 须为 5 而非 4
    const hosted = await commitTrialHostedQuota(env, token, { ...record })
    expect(hosted.snapshot.used).toBe(2)
    expect(hosted.record.hostedUsed).toBe(2)
    expect(hosted.record.embedUsed).toBe(5)
  })

  test('putTrialTokenRecord 成功路径仍可写', async () => {
    const token = `ytt_${'d'.repeat(64)}`
    const kv = createKvMock()
    const env = createEnv(kv)
    const record: TrialTokenRecord = {
      installId: 'x',
      createdAt: '2026-01-01T00:00:00.000Z',
      hostedUsed: 0,
      embedUsed: 0
    }
    const put = await putTrialTokenRecord(env, token, record)
    expect(put.ok).toBe(true)
  })
})
