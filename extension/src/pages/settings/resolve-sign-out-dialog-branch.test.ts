import { describe, expect, it } from 'vitest'

import {
  resolveSignOutDialogBranch,
  resolveSignOutUnsyncedCount
} from '@/pages/settings/resolve-sign-out-dialog-branch'

describe('resolveSignOutUnsyncedCount', () => {
  it('已开同步复用 pendingPushCount + 书签附注', () => {
    expect(
      resolveSignOutUnsyncedCount({
        canSync: true,
        syncEnabled: true,
        pendingPushCount: 3,
        localSyncableCount: 10,
        bookmarkNoteCount: 2
      })
    ).toBe(5)
  })

  it('未开同步或不能同步复用 localSyncableCount + 书签附注', () => {
    expect(
      resolveSignOutUnsyncedCount({
        canSync: true,
        syncEnabled: false,
        pendingPushCount: 0,
        localSyncableCount: 4,
        bookmarkNoteCount: 1
      })
    ).toBe(5)
    expect(
      resolveSignOutUnsyncedCount({
        canSync: false,
        syncEnabled: false,
        pendingPushCount: 0,
        localSyncableCount: 7,
        bookmarkNoteCount: 0
      })
    ).toBe(7)
  })
})

describe('resolveSignOutDialogBranch', () => {
  it('加载中且未知 → loading', () => {
    expect(
      resolveSignOutDialogBranch({
        syncStatusKnown: false,
        syncStatusLoading: true,
        canSync: true,
        syncEnabled: true,
        pendingPushCount: 0,
        localSyncableCount: 0,
        bookmarkNoteCount: 0
      })
    ).toEqual({ kind: 'loading' })
  })

  it('状态取不到 → status_unknown（不按已同步）', () => {
    expect(
      resolveSignOutDialogBranch({
        syncStatusKnown: false,
        syncStatusLoading: false,
        canSync: true,
        syncEnabled: true,
        pendingPushCount: 0,
        localSyncableCount: 0,
        bookmarkNoteCount: 0
      })
    ).toEqual({ kind: 'status_unknown' })
  })

  it('全部已同步（含空库）', () => {
    expect(
      resolveSignOutDialogBranch({
        syncStatusKnown: true,
        syncStatusLoading: false,
        canSync: true,
        syncEnabled: true,
        pendingPushCount: 0,
        localSyncableCount: 5,
        bookmarkNoteCount: 0
      })
    ).toEqual({ kind: 'all_synced', localSyncableCount: 5 })

    expect(
      resolveSignOutDialogBranch({
        syncStatusKnown: true,
        syncStatusLoading: false,
        canSync: false,
        syncEnabled: false,
        pendingPushCount: 0,
        localSyncableCount: 0,
        bookmarkNoteCount: 0
      })
    ).toEqual({ kind: 'all_synced', localSyncableCount: 0 })
  })

  it('有未同步且能同步 → unsynced_can_sync', () => {
    expect(
      resolveSignOutDialogBranch({
        syncStatusKnown: true,
        syncStatusLoading: false,
        canSync: true,
        syncEnabled: true,
        pendingPushCount: 2,
        localSyncableCount: 9,
        bookmarkNoteCount: 0
      })
    ).toEqual({ kind: 'unsynced_can_sync', unsyncedCount: 2 })
  })

  it('有未同步且不能同步 → unsynced_cannot_sync（Free / 到期）', () => {
    expect(
      resolveSignOutDialogBranch({
        syncStatusKnown: true,
        syncStatusLoading: false,
        canSync: false,
        syncEnabled: false,
        pendingPushCount: 0,
        localSyncableCount: 3,
        bookmarkNoteCount: 1
      })
    ).toEqual({ kind: 'unsynced_cannot_sync', unsyncedCount: 4 })
  })

  it('仅书签附注也进入未同步分支', () => {
    expect(
      resolveSignOutDialogBranch({
        syncStatusKnown: true,
        syncStatusLoading: false,
        canSync: true,
        syncEnabled: true,
        pendingPushCount: 0,
        localSyncableCount: 4,
        bookmarkNoteCount: 2
      })
    ).toEqual({ kind: 'unsynced_can_sync', unsyncedCount: 2 })
  })
})
