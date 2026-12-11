/**
 * 试用令牌 ensure：已有会话跳过；Turnstile 失败；签发成功落盘。
 */

import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  ensureTrialToken,
  resetEnsureTrialTokenForTests,
  type EnsureTrialTokenDeps
} from '@/infrastructure/auth/ensure-trial-token'
import type { TrialTokenSession } from '@/core/identity/trial-token-session'

const INSTALL_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

function makeSession(overrides: Partial<TrialTokenSession> = {}): TrialTokenSession {
  return {
    trialToken: 'ytt_' + 'a'.repeat(64),
    installId: INSTALL_ID,
    createdAt: '2026-12-12T00:00:00.000Z',
    hostedLimit: 15,
    embedLimit: 30,
    hostedUsed: 0,
    embedUsed: 0,
    ...overrides
  }
}

describe('ensureTrialToken', () => {
  beforeEach(() => {
    resetEnsureTrialTokenForTests()
  })

  it('已有本机会话 → already，不调 Turnstile / 签发', async () => {
    const existing = makeSession()
    const getTurnstileToken = vi.fn(async () => 'should-not-run')
    const issueTrialToken = vi.fn()
    const deps: EnsureTrialTokenDeps = {
      getTurnstileToken,
      issueTrialToken: issueTrialToken as EnsureTrialTokenDeps['issueTrialToken'],
      getOrCreateInstallId: async () => INSTALL_ID,
      getSession: async () => existing,
      setSession: vi.fn()
    }
    const result = await ensureTrialToken(deps)
    expect(result).toEqual({ status: 'ready', session: existing, note: 'already' })
    expect(getTurnstileToken).not.toHaveBeenCalled()
    expect(issueTrialToken).not.toHaveBeenCalled()
  })

  it('Turnstile 不可用 → captcha_unavailable', async () => {
    const deps: EnsureTrialTokenDeps = {
      getTurnstileToken: async () => null,
      issueTrialToken: vi.fn() as unknown as EnsureTrialTokenDeps['issueTrialToken'],
      getOrCreateInstallId: async () => INSTALL_ID,
      getSession: async () => null,
      setSession: vi.fn()
    }
    await expect(ensureTrialToken(deps)).resolves.toEqual({
      status: 'failed',
      error: 'captcha_unavailable'
    })
  })

  it('签发成功 → 落盘 session；note=issued', async () => {
    const setSession = vi.fn(async () => undefined)
    const deps: EnsureTrialTokenDeps = {
      getTurnstileToken: async () => 'cf-token',
      issueTrialToken: async () => ({
        trialToken: 'ytt_' + 'b'.repeat(64),
        installId: INSTALL_ID,
        createdAt: '2026-12-12T01:00:00.000Z',
        reused: false,
        hostedLimit: 15,
        embedLimit: 30,
        hostedUsed: 0,
        embedUsed: 0
      }),
      getOrCreateInstallId: async () => INSTALL_ID,
      getSession: async () => null,
      setSession
    }
    const result = await ensureTrialToken(deps)
    expect(result.status).toBe('ready')
    if (result.status !== 'ready') return
    expect(result.note).toBe('issued')
    expect(result.session.trialToken.startsWith('ytt_')).toBe(true)
    expect(setSession).toHaveBeenCalledTimes(1)
  })

  it('Worker 幂等 reused → note=reused', async () => {
    const deps: EnsureTrialTokenDeps = {
      getTurnstileToken: async () => 'cf-token',
      issueTrialToken: async () => ({
        trialToken: 'ytt_' + 'c'.repeat(64),
        installId: INSTALL_ID,
        createdAt: '2026-12-12T01:00:00.000Z',
        reused: true,
        hostedLimit: 15,
        embedLimit: 30,
        hostedUsed: 3,
        embedUsed: 1
      }),
      getOrCreateInstallId: async () => INSTALL_ID,
      getSession: async () => null,
      setSession: async () => undefined
    }
    const result = await ensureTrialToken(deps)
    expect(result.status).toBe('ready')
    if (result.status !== 'ready') return
    expect(result.note).toBe('reused')
    expect(result.session.hostedUsed).toBe(3)
  })

  it('签发抛错 → issue_failed', async () => {
    const deps: EnsureTrialTokenDeps = {
      getTurnstileToken: async () => 'cf-token',
      issueTrialToken: async () => {
        throw new Error('network')
      },
      getOrCreateInstallId: async () => INSTALL_ID,
      getSession: async () => null,
      setSession: vi.fn()
    }
    await expect(ensureTrialToken(deps)).resolves.toEqual({
      status: 'failed',
      error: 'issue_failed'
    })
  })
})
