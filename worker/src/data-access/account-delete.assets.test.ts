/**
 * deleteAccountForOwner 经 deleteAllCloudMemoryForOwner 覆盖 asset 两表（ADR-033 I1）。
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

describe('deleteAccountForOwner asset 覆盖', () => {
  test('结果含 deletedPreferences / deletedBookmarkNotes 并注销 Auth', async () => {
    spyOn(supabaseMod, 'hasSupabase').mockReturnValue(true)
    spyOn(deviceTokenKv, 'revokeAllDevicesForUser').mockResolvedValue(undefined)
    spyOn(deviceTokenKv, 'markAccountDeletionStarted').mockResolvedValue(undefined)
    spyOn(deviceTokenKv, 'deleteUserMeta').mockResolvedValue(undefined)
    spyOn(memoryItems, 'deleteAllCloudMemoryForOwner').mockResolvedValue({
      deletedMediaRefs: 0,
      deletedMediaBlobs: 0,
      deletedMediaR2Objects: 0,
      deletedItems: 2,
      deletedBackups: 1,
      deletedPreferences: 1,
      deletedBookmarkNotes: 5,
      deletedNoteEntries: 0
    })
    spyOn(dualThread, 'deleteAllDualThreadSketchesForUser').mockResolvedValue({
      deletedCount: 0
    })
    const deleteUser = async () => ({ error: null })
    spyOn(supabaseMod, 'createSupabaseClient').mockReturnValue({
      auth: { admin: { deleteUser } }
    } as never)

    const result = await deleteAccountForOwner({} as Env, USER_ID)
    expect(result).toEqual({
      deletedItems: 2,
      deletedBackups: 1,
      deletedPreferences: 1,
      deletedBookmarkNotes: 5,
      deletedNoteEntries: 0,
      deletedMediaRefs: 0,
      deletedMediaBlobs: 0,
      deletedMediaR2Objects: 0,
      deletedDualThreadSketches: 0
    })
  })
})
