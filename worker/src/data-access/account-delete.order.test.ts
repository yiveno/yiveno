/**
 * deleteAccountForOwner：先撤全设备、标记删除中，再清云数据，最后 deleteUser（可重试续跑）。
 */

import { afterEach, describe, expect, mock, spyOn, test } from 'bun:test'

import { deleteAccountForOwner } from './account-delete'
import * as dualThread from './dual-thread-sketches'
import * as memoryItems from './memory-items'
import * as supabaseMod from './supabase'
import * as deviceTokenKv from '../services/auth/device-token-kv'
import type { Env } from '../types/env'

const USER_ID = '11111111-1111-4111-8111-111111111111'

afterEach(() => {
  mock.restore()
})

describe('deleteAccountForOwner 删除顺序与 KV 止血', () => {
  test('先 revokeAll → 标记删除中 → 清云 → deleteUser', async () => {
    const order: string[] = []
    spyOn(supabaseMod, 'hasSupabase').mockReturnValue(true)
    spyOn(deviceTokenKv, 'revokeAllDevicesForUser').mockImplementation(async () => {
      order.push('revoke')
    })
    spyOn(deviceTokenKv, 'markAccountDeletionStarted').mockImplementation(async () => {
      order.push('mark')
    })
    spyOn(memoryItems, 'deleteAllCloudMemoryForOwner').mockImplementation(async () => {
      order.push('cloud')
      return {
        deletedMediaRefs: 0,
        deletedMediaBlobs: 0,
        deletedMediaR2Objects: 0,
        deletedItems: 0,
        deletedBackups: 0,
        deletedPreferences: 0,
        deletedBookmarkNotes: 0,
        deletedNoteEntries: 0
      }
    })
    spyOn(dualThread, 'deleteAllDualThreadSketchesForUser').mockResolvedValue({
      deletedCount: 0
    })
    spyOn(deviceTokenKv, 'deleteUserMeta').mockImplementation(async () => {
      order.push('meta')
    })
    const deleteUser = async () => {
      order.push('deleteUser')
      return { error: null }
    }
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue({
      auth: { admin: { deleteUser } }
    } as never)

    await deleteAccountForOwner({} as Env, USER_ID)

    expect(order).toEqual(['revoke', 'mark', 'cloud', 'meta', 'deleteUser'])
  })
})
