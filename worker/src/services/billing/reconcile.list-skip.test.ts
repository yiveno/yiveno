/**
 * cron 列表查询基础设施失败 → 记探针并跳过本轮（不折成空列表）。
 */

import { afterEach, describe, expect, jest, test } from 'bun:test'

import type { Env } from '../../types/env'
import { SupabaseDataAccessError } from '../../data-access/supabase'
import { reconcileStaleActiveSubscriptions } from './reconcile'

const env = {} as Env

describe('reconcileStaleActiveSubscriptions · 列表失败跳过', () => {
  afterEach(() => {
    jest.restoreAllMocks()
  })

  test('listSubscriptionsNeedingVerify 抛 supabase_unavailable → skipped，不扫行', async () => {
    const supabase = await import('../../data-access/supabase')
    jest
      .spyOn(supabase, 'listSubscriptionsNeedingVerify')
      .mockRejectedValue(new SupabaseDataAccessError('08006'))
    const upsert = jest.spyOn(supabase, 'upsertSubscription')

    const result = await reconcileStaleActiveSubscriptions(env)
    expect(result).toEqual({ scanned: 0, degraded: 0, errors: 1, skipped: true })
    expect(upsert).not.toHaveBeenCalled()
  })
})
