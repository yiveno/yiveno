/**
 * 基础设施错误不得折成业务空值（P0-07/08/09）。
 * 注入 Postgrest error / 非 23505 → 抛 SupabaseDataAccessError。
 */

import { afterEach, describe, expect, jest, test } from 'bun:test'
import * as supabaseJs from '@supabase/supabase-js'

import type { Env } from '../types/env'
import {
  getLatestUserSubscriptionRow,
  getPaymentRecordByProviderTransactionId,
  getSubscriptionByProviderId,
  getUserSubscription,
  insertBillingEvent,
  isSupabaseDataAccessError,
  listSubscriptionsNeedingVerify,
  SupabaseDataAccessError,
  userExistsInProject
} from './supabase'

const env = {
  SUPABASE_URL: 'https://example.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-key'
} as Env

type QueryResult = { data: unknown; error: { code?: string; message?: string } | null }

function chainFor(result: QueryResult): Record<string, unknown> {
  const chain: Record<string, unknown> = {}
  const passthrough = () => chain
  for (const key of ['select', 'eq', 'gt', 'is', 'order', 'limit', 'update', 'delete', 'or']) {
    chain[key] = passthrough
  }
  chain.maybeSingle = async () => result
  chain.single = async () => result
  // list 类查询：await 整条链（无 maybeSingle）
  chain.then = (resolve: (v: QueryResult) => unknown, reject?: (e: unknown) => unknown) =>
    Promise.resolve(result).then(resolve, reject)
  // insert：可 await，也可继续 .select()
  chain.insert = () => {
    const insertChain = {
      ...chain,
      then: (resolve: (v: QueryResult) => unknown, reject?: (e: unknown) => unknown) =>
        Promise.resolve(result).then(resolve, reject)
    }
    return insertChain
  }
  return chain
}

function mockCreateClient(result: QueryResult): void {
  jest.spyOn(supabaseJs, 'createClient').mockReturnValue({
    from: () => chainFor(result)
  } as never)
}

describe('supabase 错误折叠门禁', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  test('getUserSubscription：查询 error → 抛 supabase_unavailable，不返 null', async () => {
    mockCreateClient({ data: null, error: { code: 'PGRST301', message: 'timeout' } })
    try {
      await getUserSubscription(env, 'u1')
      expect.unreachable('应抛 SupabaseDataAccessError')
    } catch (err) {
      expect(isSupabaseDataAccessError(err)).toBe(true)
      expect((err as { code: string }).code).toBe('supabase_unavailable')
    }
  })

  test('getLatestUserSubscriptionRow：查询 error → 抛错不返 null', async () => {
    mockCreateClient({ data: null, error: { code: '57014', message: 'cancel' } })
    await expect(getLatestUserSubscriptionRow(env, 'u1')).rejects.toBeInstanceOf(
      SupabaseDataAccessError
    )
  })

  test('userExistsInProject：DB error → 抛错不返 false（禁止折 unknown_user）', async () => {
    mockCreateClient({ data: null, error: { code: '08006', message: 'conn' } })
    await expect(
      userExistsInProject(env, '11111111-1111-4111-8111-111111111111')
    ).rejects.toBeInstanceOf(SupabaseDataAccessError)
  })

  test('getSubscriptionByProviderId：查询 error → 抛错不返 null', async () => {
    mockCreateClient({ data: null, error: { code: '57P01', message: 'admin' } })
    await expect(getSubscriptionByProviderId(env, 'sub_x')).rejects.toBeInstanceOf(
      SupabaseDataAccessError
    )
  })

  test('getPaymentRecordByProviderTransactionId：查询 error → 抛错不返 null', async () => {
    mockCreateClient({ data: null, error: { code: 'XX000', message: 'internal' } })
    await expect(getPaymentRecordByProviderTransactionId(env, 'pay_1')).rejects.toBeInstanceOf(
      SupabaseDataAccessError
    )
  })

  test('insertBillingEvent：仅 23505 → false；其它 code → 抛错', async () => {
    mockCreateClient({ data: null, error: { code: '23505', message: 'duplicate' } })
    expect(await insertBillingEvent(env, { provider_event_id: 'evt_dup', result: 'applied' })).toBe(
      false
    )

    jest.restoreAllMocks()
    mockCreateClient({ data: null, error: { code: '57014', message: 'cancel' } })
    await expect(
      insertBillingEvent(env, { provider_event_id: 'evt_fail', result: 'applied' })
    ).rejects.toBeInstanceOf(SupabaseDataAccessError)
  })

  test('getUserSubscription：无行（error=null, data=null）→ null', async () => {
    mockCreateClient({ data: null, error: null })
    expect(await getUserSubscription(env, 'u1')).toBeNull()
  })

  test('getUserSubscription：Supabase 未配置 → 抛错不返 null', async () => {
    const emptyEnv = { SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '' } as Env
    await expect(getUserSubscription(emptyEnv, 'u1')).rejects.toBeInstanceOf(
      SupabaseDataAccessError
    )
  })

  test('listSubscriptionsNeedingVerify：查询 error → 抛错不返空数组', async () => {
    mockCreateClient({ data: null, error: { code: '08006', message: 'conn' } })
    await expect(
      listSubscriptionsNeedingVerify(env, new Date().toISOString(), 10)
    ).rejects.toBeInstanceOf(SupabaseDataAccessError)
  })
})
