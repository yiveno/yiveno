import { describe, expect, it } from 'vitest'

import {
  countPendingBlockedByDeadLetters,
  isPushDeadLetterBlocking,
  mergePushDeadLetterEntry,
  reconcilePushDeadLetters
} from '@/core/identity/sync-push-dead-letter'

describe('sync-push-dead-letter', () => {
  it('同 updatedAt 挡住；编辑后放行', () => {
    const entry = mergePushDeadLetterEntry(undefined, {
      reason: 'invalid_payload',
      updatedAtAtFailure: '2026-01-01T02:00:00.000Z',
      nowIso: '2026-01-01T03:00:00.000Z'
    })
    expect(isPushDeadLetterBlocking(entry, '2026-01-01T02:00:00.000Z')).toBe(true)
    expect(isPushDeadLetterBlocking(entry, '2026-01-01T04:00:00.000Z')).toBe(false)
  })

  it('reconcile：编辑后从死信表移除', () => {
    const id = '00000000-0000-4000-8000-000000000001'
    const dead = {
      [id]: mergePushDeadLetterEntry(undefined, {
        reason: 'owner_mismatch',
        updatedAtAtFailure: '2026-01-01T02:00:00.000Z',
        nowIso: '2026-01-01T03:00:00.000Z'
      })
    }
    const next = reconcilePushDeadLetters(dead, [{ id, updatedAt: '2026-01-01T05:00:00.000Z' }])
    expect(next).toBeUndefined()
  })

  it('pending 扣减只计水位之上死信', () => {
    const dead = {
      '00000000-0000-4000-8000-000000000001': mergePushDeadLetterEntry(undefined, {
        reason: 'invalid_payload',
        updatedAtAtFailure: '2026-01-01T02:00:00.000Z',
        nowIso: '2026-01-01T03:00:00.000Z'
      }),
      '00000000-0000-4000-8000-000000000002': mergePushDeadLetterEntry(undefined, {
        reason: 'invalid_payload',
        updatedAtAtFailure: '2026-01-01T00:30:00.000Z',
        nowIso: '2026-01-01T03:00:00.000Z'
      })
    }
    expect(countPendingBlockedByDeadLetters(dead, '2026-01-01T01:00:00.000Z')).toBe(1)
  })
})
