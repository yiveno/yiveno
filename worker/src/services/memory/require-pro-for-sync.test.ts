import { afterEach, describe, expect, mock, test } from 'bun:test'
import { restoreRequireProUserModule } from '../../test-support/restore-require-pro-user'
import type { Env } from '../../types/env'

describe('denyUnlessActivePro', () => {
  afterEach(async () => {
    // 避免 mock.module 残留污染其它文件的真实 Pro 门禁
    await restoreRequireProUserModule()
  })

  test('非 Pro → pro_required', async () => {
    mock.module('../ai/require-pro-user', () => ({
      isActiveProUser: async () => false
    }))
    const { denyUnlessActivePro } = await import('./require-pro-for-sync')
    const denied = await denyUnlessActivePro({} as Env, 'user_1')
    expect(denied).toEqual({ error: 'pro_required', status: 403 })
  })

  test('有效 Pro → null', async () => {
    mock.module('../ai/require-pro-user', () => ({
      isActiveProUser: async () => true
    }))
    const { denyUnlessActivePro } = await import('./require-pro-for-sync')
    const denied = await denyUnlessActivePro({} as Env, 'user_1')
    expect(denied).toBeNull()
  })

  test('订阅查询抛 supabase_unavailable → 503，不折 pro_required', async () => {
    const { SupabaseDataAccessError } = await import('../../data-access/supabase')
    mock.module('../ai/require-pro-user', () => ({
      isActiveProUser: async () => {
        throw new SupabaseDataAccessError('PGRST301')
      }
    }))
    const { denyUnlessActivePro } = await import('./require-pro-for-sync')
    const denied = await denyUnlessActivePro({} as Env, 'user_1')
    expect(denied).toEqual({
      error: 'subscription_status_failed',
      status: 503,
      reasonCode: 'PGRST301'
    })
  })
})
