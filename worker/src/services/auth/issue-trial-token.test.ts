/**
 * 试用令牌签发：Turnstile 失败 / 限频 / 幂等重取。
 */

import { beforeEach, describe, expect, test } from 'bun:test'

import type { Env } from '../../types/env'
import { TRIAL_ISSUE_INSTALL_DAILY_LIMIT, issueTrialToken } from './issue-trial-token'
import {
  TRIAL_TOKEN_PREFIX,
  getTrialTokenRecord,
  putInstallTrialIndex,
  putTrialTokenRecord
} from './trial-token-kv'

function createKvMock() {
  const store = new Map<string, string>()
  return {
    store,
    async get(key: string): Promise<string | null> {
      return store.get(key) ?? null
    },
    async put(key: string, value: string): Promise<void> {
      store.set(key, value)
    },
    async delete(key: string): Promise<void> {
      store.delete(key)
    }
  }
}

const INSTALL_A = '11111111-1111-4111-8111-111111111111'
const INSTALL_B = '22222222-2222-4222-8222-222222222222'

describe('issueTrialToken', () => {
  let kv: ReturnType<typeof createKvMock>
  let env: Env

  beforeEach(() => {
    kv = createKvMock()
    env = {
      AI_USAGE_KV: kv,
      TURNSTILE_SECRET_KEY: 'secret'
    } as unknown as Env
  })

  test('首次签发：Turnstile 通过 → 返回 ytt_ 令牌与 500/1000 上限', async () => {
    const result = await issueTrialToken(
      env,
      { installId: INSTALL_A, turnstileToken: 'tok', ip: '1.1.1.1' },
      { verifyTurnstile: async () => ({ ok: true }) }
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.trialToken.startsWith(TRIAL_TOKEN_PREFIX)).toBe(true)
    expect(result.reused).toBe(false)
    expect(result.hostedLimit).toBe(500)
    expect(result.embedLimit).toBe(1000)
    expect(result.hostedUsed).toBe(0)
    expect(result.embedUsed).toBe(0)

    const record = await getTrialTokenRecord(env, result.trialToken)
    expect(record?.installId).toBe(INSTALL_A)
  })

  test('同 installId 幂等重取：不验 Turnstile、reused=true', async () => {
    const first = await issueTrialToken(
      env,
      { installId: INSTALL_A, turnstileToken: 'tok', ip: '1.1.1.1' },
      { verifyTurnstile: async () => ({ ok: true }) }
    )
    expect(first.ok).toBe(true)
    if (!first.ok) return

    let verifyCalls = 0
    const second = await issueTrialToken(
      env,
      { installId: INSTALL_A, turnstileToken: '', ip: '1.1.1.1' },
      {
        verifyTurnstile: async () => {
          verifyCalls += 1
          return { ok: false, reason: 'missing_token' }
        }
      }
    )
    expect(second.ok).toBe(true)
    if (!second.ok) return
    expect(second.reused).toBe(true)
    expect(second.trialToken).toBe(first.trialToken)
    expect(verifyCalls).toBe(0)
  })

  test('invalid_install_id', async () => {
    const result = await issueTrialToken(
      env,
      { installId: 'not-a-uuid', turnstileToken: 't', ip: null },
      { verifyTurnstile: async () => ({ ok: true }) }
    )
    expect(result).toEqual({ ok: false, status: 400, error: 'invalid_install_id' })
  })

  test('captcha_required / captcha_failed / captcha_not_configured', async () => {
    const missing = await issueTrialToken(
      env,
      { installId: INSTALL_A, turnstileToken: '', ip: null },
      { verifyTurnstile: async () => ({ ok: false, reason: 'missing_token' }) }
    )
    expect(missing).toEqual({ ok: false, status: 400, error: 'captcha_required' })

    const failed = await issueTrialToken(
      env,
      { installId: INSTALL_A, turnstileToken: 'x', ip: null },
      { verifyTurnstile: async () => ({ ok: false, reason: 'verify_failed' }) }
    )
    expect(failed).toEqual({ ok: false, status: 400, error: 'captcha_failed' })

    const noSecret = await issueTrialToken(
      env,
      { installId: INSTALL_A, turnstileToken: 'x', ip: null },
      { verifyTurnstile: async () => ({ ok: false, reason: 'missing_secret' }) }
    )
    expect(noSecret).toEqual({ ok: false, status: 503, error: 'captcha_not_configured' })
  })

  test('rate_limited：同 install 日新签发超限', async () => {
    for (let i = 0; i < TRIAL_ISSUE_INSTALL_DAILY_LIMIT; i++) {
      // 每次换新 install 不算；这里同 install 需绕过幂等——先清 index 再签会撞限频
      // 直接预填计数器
    }
    const day = new Date().toISOString().slice(0, 10)
    await kv.put(
      `trial_issue_rl_install:${INSTALL_A}:${day}`,
      String(TRIAL_ISSUE_INSTALL_DAILY_LIMIT)
    )

    const result = await issueTrialToken(
      env,
      { installId: INSTALL_A, turnstileToken: 't', ip: '1.1.1.1' },
      { verifyTurnstile: async () => ({ ok: true }) }
    )
    expect(result).toEqual({ ok: false, status: 429, error: 'rate_limited' })
  })

  test('kv_unavailable', async () => {
    const noKv = { TURNSTILE_SECRET_KEY: 'secret' } as unknown as Env
    const result = await issueTrialToken(
      noKv,
      { installId: INSTALL_A, turnstileToken: 't', ip: null },
      { verifyTurnstile: async () => ({ ok: true }) }
    )
    expect(result).toEqual({ ok: false, status: 503, error: 'kv_unavailable' })
  })

  test('读 install_trial KV 抛错 → auth_unavailable，不覆盖重签归零', async () => {
    const failingKv = {
      get: async () => {
        throw new Error('kv_transient')
      },
      put: async () => {
        throw new Error('should_not_put')
      },
      delete: async () => undefined
    }
    const failingEnv = {
      AI_USAGE_KV: failingKv,
      TURNSTILE_SECRET_KEY: 'secret'
    } as unknown as Env

    const result = await issueTrialToken(
      failingEnv,
      { installId: INSTALL_A, turnstileToken: 't', ip: null },
      { verifyTurnstile: async () => ({ ok: true }) }
    )
    expect(result).toEqual({ ok: false, status: 503, error: 'auth_unavailable' })
  })

  test('索引可读但 trialtok KV 抛错 → auth_unavailable，不重签归零', async () => {
    const existingToken = `${TRIAL_TOKEN_PREFIX}${'c'.repeat(64)}`
    await putInstallTrialIndex(env, INSTALL_A, {
      trialToken: existingToken,
      createdAt: new Date().toISOString()
    })
    const originalGet = kv.get.bind(kv)
    kv.get = async (key: string) => {
      if (key.startsWith('trialtok:')) {
        throw new Error('kv_transient')
      }
      return originalGet(key)
    }

    const result = await issueTrialToken(
      env,
      { installId: INSTALL_A, turnstileToken: 't', ip: null },
      { verifyTurnstile: async () => ({ ok: true }) }
    )
    expect(result).toEqual({ ok: false, status: 503, error: 'auth_unavailable' })
    // install_trial 索引未被覆盖
    const idx = await originalGet(`install_trial:${INSTALL_A}`)
    expect(idx).toBeTruthy()
    expect(JSON.parse(idx!).trialToken).toBe(existingToken)
  })

  test('不同 installId 各自独立额度', async () => {
    const a = await issueTrialToken(
      env,
      { installId: INSTALL_A, turnstileToken: 't', ip: '1.1.1.1' },
      { verifyTurnstile: async () => ({ ok: true }) }
    )
    const b = await issueTrialToken(
      env,
      { installId: INSTALL_B, turnstileToken: 't', ip: '1.1.1.1' },
      { verifyTurnstile: async () => ({ ok: true }) }
    )
    expect(a.ok && b.ok).toBe(true)
    if (!a.ok || !b.ok) return
    expect(a.trialToken).not.toBe(b.trialToken)
  })

  test('索引存在但令牌记录缺失 → 重新签发', async () => {
    const staleToken = `${TRIAL_TOKEN_PREFIX}${'a'.repeat(64)}`
    await putInstallTrialIndex(env, INSTALL_A, {
      trialToken: staleToken,
      createdAt: new Date().toISOString()
    })
    // 故意不写 trialtok

    const result = await issueTrialToken(
      env,
      { installId: INSTALL_A, turnstileToken: 't', ip: null },
      { verifyTurnstile: async () => ({ ok: true }) }
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.reused).toBe(false)
    expect(result.trialToken).not.toBe(staleToken)
  })

  test('已撤销记录 → 重新签发', async () => {
    const token = `${TRIAL_TOKEN_PREFIX}${'b'.repeat(64)}`
    await putTrialTokenRecord(env, token, {
      installId: INSTALL_A,
      createdAt: new Date().toISOString(),
      hostedUsed: 3,
      embedUsed: 1,
      revokedAt: new Date().toISOString()
    })
    await putInstallTrialIndex(env, INSTALL_A, {
      trialToken: token,
      createdAt: new Date().toISOString()
    })

    const result = await issueTrialToken(
      env,
      { installId: INSTALL_A, turnstileToken: 't', ip: null },
      { verifyTurnstile: async () => ({ ok: true }) }
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.reused).toBe(false)
    expect(result.hostedUsed).toBe(0)
  })
})
