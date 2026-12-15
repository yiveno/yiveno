import { describe, expect, it } from 'vitest'

import {
  resolveSignOutDialogBranch,
  resolveSignOutExportComposition,
  resolveSignOutExportCompositionFooterKind,
  resolveSignOutExportWarnCount,
  resolveSignOutLocalOnlyCount,
  shouldShowSignOutExportComposition,
  sumSignOutExportComposition
} from '@/pages/settings/resolve-sign-out-dialog-branch'

describe('resolveSignOutLocalOnlyCount', () => {
  it('合计 localProfile 摘录、书签附注、亲写偏好与 ready 图', () => {
    expect(
      resolveSignOutLocalOnlyCount({
        localProfileSyncableCount: 3,
        bookmarkNoteCount: 2,
        localOnlyPreferenceCount: 1,
        readyImageCount: 4
      })
    ).toBe(10)
  })
})

describe('resolveSignOutExportWarnCount', () => {
  it('本机独有强制导出时计入账号 pending', () => {
    expect(
      resolveSignOutExportWarnCount({
        pendingPushCount: 4,
        localProfileSyncableCount: 1,
        bookmarkNoteCount: 2,
        localOnlyPreferenceCount: 0,
        readyImageCount: 0,
        accountPendingPreservableBySync: false
      })
    ).toBe(7)
  })
})

describe('resolveSignOutExportComposition', () => {
  it('单类别：仅书签附注', () => {
    expect(
      resolveSignOutExportComposition({
        pendingPushCount: 0,
        localProfileSyncableCount: 0,
        bookmarkNoteCount: 2,
        localOnlyPreferenceCount: 0,
        readyImageCount: 0
      })
    ).toEqual([{ category: 'bookmark_notes', count: 2 }])
  })

  it('多类别：固定顺序且跳过零值', () => {
    expect(
      resolveSignOutExportComposition({
        pendingPushCount: 0,
        localProfileSyncableCount: 1,
        bookmarkNoteCount: 0,
        localOnlyPreferenceCount: 3,
        readyImageCount: 2
      })
    ).toEqual([
      { category: 'unsynced_excerpts', count: 1 },
      { category: 'written_preferences', count: 3 },
      { category: 'saved_images', count: 2 }
    ])
  })

  it('含账号待同步：未同步的摘录 = pending + localProfile', () => {
    expect(
      resolveSignOutExportComposition({
        pendingPushCount: 5,
        localProfileSyncableCount: 2,
        bookmarkNoteCount: 1,
        localOnlyPreferenceCount: 0,
        readyImageCount: 0
      })
    ).toEqual([
      { category: 'unsynced_excerpts', count: 7 },
      { category: 'bookmark_notes', count: 1 }
    ])
  })

  it('明细之和等于导出警告总数', () => {
    const input = {
      pendingPushCount: 4,
      localProfileSyncableCount: 1,
      bookmarkNoteCount: 2,
      localOnlyPreferenceCount: 3,
      readyImageCount: 5
    }
    const parts = resolveSignOutExportComposition(input)
    const warn = resolveSignOutExportWarnCount({
      ...input,
      accountPendingPreservableBySync: false
    })
    expect(sumSignOutExportComposition(parts)).toBe(warn)
    expect(warn).toBe(15)
  })

  it('同步分支与已同步分支不展示构成明细行', () => {
    expect(
      shouldShowSignOutExportComposition({ kind: 'unsynced_can_sync', unsyncedCount: 3 })
    ).toBe(false)
    expect(shouldShowSignOutExportComposition({ kind: 'all_synced', localSyncableCount: 5 })).toBe(
      false
    )
    expect(
      shouldShowSignOutExportComposition({ kind: 'unsynced_cannot_sync', unsyncedCount: 2 })
    ).toBe(true)
  })
})

describe('resolveSignOutExportCompositionFooterKind', () => {
  it('无未同步摘录 → non_excerpt_only', () => {
    const parts = resolveSignOutExportComposition({
      pendingPushCount: 0,
      localProfileSyncableCount: 0,
      bookmarkNoteCount: 2,
      localOnlyPreferenceCount: 0,
      readyImageCount: 0
    })
    expect(resolveSignOutExportCompositionFooterKind(parts)).toBe('non_excerpt_only')
    expect(sumSignOutExportComposition(parts)).toBe(2)
  })

  it('只有未同步摘录 → excerpts_only', () => {
    const parts = resolveSignOutExportComposition({
      pendingPushCount: 3,
      localProfileSyncableCount: 1,
      bookmarkNoteCount: 0,
      localOnlyPreferenceCount: 0,
      readyImageCount: 0
    })
    expect(resolveSignOutExportCompositionFooterKind(parts)).toBe('excerpts_only')
    expect(sumSignOutExportComposition(parts)).toBe(4)
  })

  it('未同步摘录与附注/偏好/图片混合 → mixed', () => {
    const parts = resolveSignOutExportComposition({
      pendingPushCount: 2,
      localProfileSyncableCount: 0,
      bookmarkNoteCount: 1,
      localOnlyPreferenceCount: 0,
      readyImageCount: 3
    })
    expect(resolveSignOutExportCompositionFooterKind(parts)).toBe('mixed')
    expect(sumSignOutExportComposition(parts)).toBe(6)
  })
})

describe('resolveSignOutDialogBranch', () => {
  const base = {
    syncStatusKnown: true,
    syncStatusLoading: false,
    subscriptionKnown: true,
    subscriptionLoading: false,
    canSync: true,
    syncEnabled: true,
    pendingPushCount: 0,
    localProfileSyncableCount: 0,
    localSyncableCount: 0,
    bookmarkNoteCount: 0,
    localOnlyPreferenceCount: 0,
    readyImageCount: 0
  }

  it('加载中且未知 → loading', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        syncStatusKnown: false,
        syncStatusLoading: true
      })
    ).toEqual({ kind: 'loading' })
  })

  it('状态取不到 → status_unknown（不按已同步）', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        syncStatusKnown: false,
        syncStatusLoading: false
      })
    ).toEqual({ kind: 'status_unknown' })
  })

  it('五类全零 → all_synced（含空库）', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        localSyncableCount: 5
      })
    ).toEqual({ kind: 'all_synced', localSyncableCount: 5 })

    expect(resolveSignOutDialogBranch(base)).toEqual({
      kind: 'all_synced',
      localSyncableCount: 0
    })
  })

  it('仅账号待同步且能同步 → unsynced_can_sync', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        pendingPushCount: 2,
        localSyncableCount: 9
      })
    ).toEqual({ kind: 'unsynced_can_sync', unsyncedCount: 2 })
  })

  it('仅账号待同步且不能同步 → unsynced_cannot_sync（Free；无升级字段）', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        canSync: false,
        syncEnabled: false,
        pendingPushCount: 4,
        localSyncableCount: 4
      })
    ).toEqual({ kind: 'unsynced_cannot_sync', unsyncedCount: 4 })
  })

  it('仅书签附注 → 导出分支（即使能同步也不走同步）', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        canSync: true,
        syncEnabled: true,
        pendingPushCount: 0,
        localSyncableCount: 4,
        bookmarkNoteCount: 2
      })
    ).toEqual({ kind: 'unsynced_cannot_sync', unsyncedCount: 2 })
  })

  it('仅亲写偏好非零 → 导出分支', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        canSync: true,
        localOnlyPreferenceCount: 1,
        localSyncableCount: 0
      })
    ).toEqual({ kind: 'unsynced_cannot_sync', unsyncedCount: 1 })
  })

  it('仅 ready 图片非零 → 导出分支', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        canSync: true,
        readyImageCount: 3,
        localSyncableCount: 2
      })
    ).toEqual({ kind: 'unsynced_cannot_sync', unsyncedCount: 3 })
  })

  it('仅画像事实非零不在五类内 → 仍可 all_synced', () => {
    // 画像事实不计 localOnly；分支输入无 portrait 字段
    expect(
      resolveSignOutDialogBranch({
        ...base,
        localSyncableCount: 2
      })
    ).toEqual({ kind: 'all_synced', localSyncableCount: 2 })
  })

  it('localProfile 有摘录且账号 pending=0 → 不进 all_synced', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        pendingPushCount: 0,
        localProfileSyncableCount: 3,
        localSyncableCount: 3
      })
    ).toEqual({ kind: 'unsynced_cannot_sync', unsyncedCount: 3 })
  })

  it('本机独有 + 账号 pending → 导出并合计警告', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        canSync: true,
        pendingPushCount: 5,
        bookmarkNoteCount: 1
      })
    ).toEqual({ kind: 'unsynced_cannot_sync', unsyncedCount: 6 })
  })

  it('订阅未知且仅账号 pending → loading；不露 cannot_sync', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        subscriptionKnown: false,
        subscriptionLoading: true,
        pendingPushCount: 2
      })
    ).toEqual({ kind: 'loading' })
  })

  it('订阅取数失败且仅账号 pending → status_unknown', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        subscriptionKnown: false,
        subscriptionLoading: false,
        pendingPushCount: 2
      })
    ).toEqual({ kind: 'status_unknown' })
  })

  it('本机独有时不因订阅未知阻断导出分支', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        subscriptionKnown: false,
        subscriptionLoading: true,
        bookmarkNoteCount: 1
      })
    ).toEqual({ kind: 'unsynced_cannot_sync', unsyncedCount: 1 })
  })
})
