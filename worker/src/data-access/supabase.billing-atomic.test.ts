/**
 * P1-13：upsert 唯一约束竞态、deleteBillingEvent 上抛、payment.failed FK 23503 容错。
 */

import { afterEach, describe, expect, jest, test } from 'bun:test'
import * as supabaseJs from '@supabase/supabase-js'

import type { Env } from '../types/env'
import {
  deleteBillingEvent,
  insertPaymentRecord,
  SupabaseDataAccessError,
  upsertSubscription
} from './supabase'

const env = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-key'
} as Env

const SUB_ID = 'sub_Iuaq622bbmmfOGrVTqdXv'
const USER_ID = '11111111-1111-4111-8111-111111111111'

type QueryResult = { data: unknown; error: { code?: string; message?: string } | null }

function makeThen(result: QueryResult): {
  then: (resolve: (v: QueryResult) => unknown, reject?: (e: unknown) => unknown) => unknown
} {
  return {
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject)
  }
}

describe('P1-13 upsertSubscription / deleteBillingEvent / payment.failed FK', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  test('upsert：select 无行 + insert 23505 → 改走 update 成功', async () => {
    const updated: Record<string, unknown> = {
      id: 'row-1',
      user_id: USER_ID,
      provider_subscription_id: SUB_ID,
      status: 'active',
      tier: 'pro'
    }
    let selectCount = 0
    let insertCount = 0
    let updateCount = 0

    jest.spyOn(supabaseJs, 'createClient').mockReturnValue({
      from: () => {
        const chain: Record<string, unknown> = {}
        const passthrough = () => chain
        for (const key of ['select', 'eq', 'order', 'limit']) {
          chain[key] = passthrough
        }
        chain.maybeSingle = async () => {
          selectCount++
          if (selectCount === 1) {
            return { data: null, error: null }
          }
          return { data: { id: 'row-1' }, error: null }
        }
        chain.single = async () => {
          if (updateCount > 0) {
            return { data: updated, error: null }
          }
          return { data: null, error: { code: '23505', message: 'duplicate' } }
        }
        chain.insert = () => {
          insertCount++
          const insertChain = {
            select: () => ({
              single: async () => {
                return { data: null, error: { code: '23505', message: 'duplicate' } }
              }
            })
          }
          return insertChain
        }
        chain.update = () => {
          updateCount++
          return {
            eq: () => ({
              select: () => ({
                single: async () => ({ data: updated, error: null })
              })
            })
          }
        }
        return chain
      }
    } as never)

    const result = await upsertSubscription(env, {
      user_id: USER_ID,
      provider_subscription_id: SUB_ID,
      status: 'active',
      tier: 'pro',
      current_period_start: '2026-08-01T00:00:00.000Z',
      current_period_end: '2026-09-01T00:00:00.000Z'
    })
    expect(insertCount).toBe(1)
    expect(updateCount).toBe(1)
    expect(selectCount).toBe(2)
    expect(result.provider_subscription_id).toBe(SUB_ID)
    expect(result.status).toBe('active')
  })

  test('deleteBillingEvent：DB error → 上抛 supabase_unavailable（不吞）', async () => {
    jest.spyOn(supabaseJs, 'createClient').mockReturnValue({
      from: () => {
        const chain: Record<string, unknown> = {}
        const passthrough = () => chain
        chain.delete = passthrough
        chain.eq = passthrough
        Object.assign(chain, makeThen({ data: null, error: { code: '08006', message: 'conn' } }))
        return chain
      }
    } as never)

    await expect(deleteBillingEvent(env, 'evt_del_fail')).rejects.toBeInstanceOf(
      SupabaseDataAccessError
    )
  })

  test('insertPaymentRecord：payment.failed + FK 23503 → 去掉 subscription_id 重试成功', async () => {
    let insertCalls = 0
    jest.spyOn(supabaseJs, 'createClient').mockReturnValue({
      from: () => {
        const chain: Record<string, unknown> = {}
        chain.insert = (payload: { provider_subscription_id?: string | null }) => {
          insertCalls++
          const isRetry = payload.provider_subscription_id == null
          return {
            select: () => ({
              single: async () => {
                if (!isRetry) {
                  return {
                    data: null,
                    error: { code: '23503', message: 'fk violation' }
                  }
                }
                return {
                  data: {
                    user_id: USER_ID,
                    provider_transaction_id: 'pay_fail_1',
                    provider_subscription_id: null,
                    amount: 0,
                    currency: 'USD',
                    status: 'failed',
                    event_type: 'payment.failed'
                  },
                  error: null
                }
              }
            })
          }
        }
        return chain
      }
    } as never)

    const result = await insertPaymentRecord(env, {
      user_id: USER_ID,
      provider_subscription_id: SUB_ID,
      provider_transaction_id: 'pay_fail_1',
      amount: 0,
      currency: 'USD',
      status: 'failed',
      event_type: 'payment.failed'
    })
    expect(insertCalls).toBe(2)
    expect(result.provider_subscription_id).toBeNull()
    expect(result.status).toBe('failed')
  })
})
