import { describe, expect, test } from 'bun:test'

import { SupabaseDataAccessError } from '../../data-access/supabase'
import {
  resolveSubscriptionStatusFailedReasonCode,
  subscriptionStatusFailedBody
} from './subscription-status-failed'

describe('subscription-status-failed', () => {
  test('SupabaseDataAccessError 细节码透传', () => {
    const err = new SupabaseDataAccessError('not_configured')
    expect(resolveSubscriptionStatusFailedReasonCode(err)).toBe('not_configured')
    expect(subscriptionStatusFailedBody(err)).toEqual({
      error: 'subscription_status_failed',
      reasonCode: 'not_configured'
    })
  })

  test('无细节 → supabase_unavailable', () => {
    const err = new SupabaseDataAccessError()
    expect(resolveSubscriptionStatusFailedReasonCode(err)).toBe('supabase_unavailable')
  })

  test('TimeoutError → timeout', () => {
    const err = new DOMException('The operation was aborted due to timeout', 'TimeoutError')
    expect(resolveSubscriptionStatusFailedReasonCode(err)).toBe('timeout')
  })

  test('未知 → unknown', () => {
    expect(resolveSubscriptionStatusFailedReasonCode(new Error('boom'))).toBe('unknown')
  })
})
