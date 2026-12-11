import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TRIAL_TOKEN_SESSION_STORAGE_KEY } from '@/core/identity/trial-token-session'
import {
  clearTrialTokenSession,
  getTrialTokenSession,
  setTrialTokenSession
} from '@/infrastructure/identity/trial-token-session-service'

const storage = new Map<string, unknown>()

vi.stubGlobal('chrome', {
  storage: {
    local: {
      get: vi.fn(async (key: string) => {
        const value = storage.get(key)
        return value === undefined ? {} : { [key]: value }
      }),
      set: vi.fn(async (items: Record<string, unknown>) => {
        for (const [k, v] of Object.entries(items)) {
          storage.set(k, v)
        }
      }),
      remove: vi.fn(async (key: string | string[]) => {
        const keys = Array.isArray(key) ? key : [key]
        for (const k of keys) {
          storage.delete(k)
        }
      })
    }
  }
})

describe('trial-token-session-service', () => {
  beforeEach(() => {
    storage.clear()
  })

  it('读写往返保留 trialToken / installId / 限额', async () => {
    const session = {
      trialToken: 'ytt_' + 'a'.repeat(64),
      installId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      createdAt: '2026-12-12T00:00:00.000Z',
      hostedLimit: 15,
      embedLimit: 30
    }
    await setTrialTokenSession(session)
    const raw = storage.get(TRIAL_TOKEN_SESSION_STORAGE_KEY) as Record<string, unknown>
    expect(raw.trialToken).toBe(session.trialToken)
    expect(raw.installId).toBe(session.installId)
    expect(raw.hostedLimit).toBe(15)

    const loaded = await getTrialTokenSession()
    expect(loaded).toEqual(session)
  })

  it('clear 后读为 null', async () => {
    await setTrialTokenSession({
      trialToken: 'ytt_' + 'b'.repeat(64),
      installId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      createdAt: '2026-12-12T00:00:00.000Z',
      hostedLimit: 15,
      embedLimit: 30
    })
    await clearTrialTokenSession()
    expect(await getTrialTokenSession()).toBeNull()
  })
})
