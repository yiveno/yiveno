/**
 * 退出弹窗分支：pending 口径 + 图片三计数；删分支行必红。
 */

import { describe, expect, it } from 'vitest'

import {
  resolveSignOutDialogBranch,
  resolveSignOutExportComposition,
  resolveSignOutExportCompositionFooterKind,
  resolveSignOutExportWarnCount,
  resolveSignOutLocalOnlyCount,
  shouldShowSignOutExportComposition,
  sumSignOutExportComposition,
  type ResolveSignOutDialogBranchInput
} from '@/pages/settings/resolve-sign-out-dialog-branch'

const zeroImages = {
  pendingImageCount: 0,
  imagePrivacyBlockedImageCount: 0,
  localProfileImageCount: 0,
  unpreservableImageCount: 0,
  readyImageCount: 0
}

describe('resolveSignOutLocalOnlyCount / export warn', () => {
  it('localOnly = localProfile 摘录 + 偏好/附注 + 图三计数 local 部分', () => {
    expect(
      resolveSignOutLocalOnlyCount({
        localProfileSyncableCount: 2,
        localProfileBookmarkNoteCount: 2,
        localProfilePreferenceCount: 1,
        localProfileImageCount: 2,
        unpreservableImageCount: 2
      })
    ).toBe(9)
  })

  it('导出警告：账号 pending 不能同步时并入；能同步时只计 localOnly', () => {
    expect(
      resolveSignOutExportWarnCount({
        pendingPushCount: 4,
        pendingPreferenceCount: 1,
        pendingBookmarkNoteCount: 2,
        pendingImageCount: 0,
        localProfileSyncableCount: 0,
        localProfileBookmarkNoteCount: 2,
        localProfilePreferenceCount: 0,
        localProfileImageCount: 0,
        unpreservableImageCount: 0,
        accountPendingPreservableBySync: false
      })
    ).toBe(9)
    expect(
      resolveSignOutExportWarnCount({
        pendingPushCount: 4,
        pendingPreferenceCount: 1,
        pendingBookmarkNoteCount: 2,
        pendingImageCount: 0,
        localProfileSyncableCount: 1,
        localProfileBookmarkNoteCount: 2,
        localProfilePreferenceCount: 0,
        localProfileImageCount: 0,
        unpreservableImageCount: 0,
        accountPendingPreservableBySync: true
      })
    ).toBe(3)
  })

  it('pending 图计入账号 pending；同步后退出可清空', () => {
    expect(
      resolveSignOutDialogBranch({
        ...zeroImages,
        syncStatusKnown: true,
        syncStatusLoading: false,
        subscriptionKnown: true,
        subscriptionLoading: false,
        canSync: true,
        syncEnabled: true,
        pendingPushCount: 0,
        localProfileSyncableCount: 0,
        localSyncableCount: 0,
        pendingPreferenceCount: 0,
        pendingBookmarkNoteCount: 0,
        localProfilePreferenceCount: 0,
        localProfileBookmarkNoteCount: 0,
        pendingImageCount: 2
      })
    ).toEqual({ kind: 'unsynced_can_sync', unsyncedCount: 2 })
  })
})

describe('resolveSignOutExportComposition', () => {
  it('按固定顺序只列非零；saved_images = 三计数之和', () => {
    expect(
      resolveSignOutExportComposition({
        pendingPushCount: 0,
        pendingPreferenceCount: 0,
        pendingBookmarkNoteCount: 0,
        pendingImageCount: 0,
        localProfileSyncableCount: 0,
        localProfileBookmarkNoteCount: 2,
        localProfilePreferenceCount: 0,
        localProfileImageCount: 0,
        unpreservableImageCount: 0
      })
    ).toEqual([{ category: 'bookmark_notes', count: 2 }])

    expect(
      resolveSignOutExportComposition({
        pendingPushCount: 0,
        pendingPreferenceCount: 3,
        pendingBookmarkNoteCount: 0,
        pendingImageCount: 1,
        localProfileSyncableCount: 0,
        localProfileBookmarkNoteCount: 0,
        localProfilePreferenceCount: 0,
        localProfileImageCount: 1,
        unpreservableImageCount: 0
      })
    ).toEqual([
      { category: 'written_preferences', count: 3 },
      { category: 'saved_images', count: 2 }
    ])

    const parts = resolveSignOutExportComposition({
      pendingPushCount: 5,
      pendingPreferenceCount: 0,
      pendingBookmarkNoteCount: 1,
      pendingImageCount: 0,
      localProfileSyncableCount: 0,
      localProfileBookmarkNoteCount: 0,
      localProfilePreferenceCount: 0,
      localProfileImageCount: 0,
      unpreservableImageCount: 0
    })
    expect(parts).toEqual([
      { category: 'unsynced_excerpts', count: 5 },
      { category: 'bookmark_notes', count: 1 }
    ])
    expect(sumSignOutExportComposition(parts)).toBe(
      resolveSignOutExportWarnCount({
        pendingPushCount: 5,
        pendingPreferenceCount: 0,
        pendingBookmarkNoteCount: 1,
        pendingImageCount: 0,
        localProfileSyncableCount: 0,
        localProfileBookmarkNoteCount: 0,
        localProfilePreferenceCount: 0,
        localProfileImageCount: 0,
        unpreservableImageCount: 0,
        accountPendingPreservableBySync: false
      })
    )
  })

  it('已同步偏好/附注（pending 0）不出现在导出构成', () => {
    expect(
      resolveSignOutExportComposition({
        pendingPushCount: 0,
        pendingPreferenceCount: 0,
        pendingBookmarkNoteCount: 0,
        pendingImageCount: 0,
        localProfileSyncableCount: 0,
        localProfileBookmarkNoteCount: 0,
        localProfilePreferenceCount: 0,
        localProfileImageCount: 0,
        unpreservableImageCount: 0
      })
    ).toEqual([])
  })
})

function footerKindFromComposition(
  input: Parameters<typeof resolveSignOutExportComposition>[0]
): ReturnType<typeof resolveSignOutExportCompositionFooterKind> {
  const parts = resolveSignOutExportComposition(input)
  return resolveSignOutExportCompositionFooterKind({
    parts,
    imagePrivacyBlockedImageCount: input.imagePrivacyBlockedImageCount ?? 0,
    unpreservableImageCount: input.unpreservableImageCount,
    localProfileImageCount: input.localProfileImageCount,
    pendingImageCount: input.pendingImageCount
  })
}

describe('resolveSignOutExportCompositionFooterKind', () => {
  it('无未同步摘录 → non_excerpt_only', () => {
    expect(
      footerKindFromComposition({
        pendingPushCount: 0,
        pendingPreferenceCount: 0,
        pendingBookmarkNoteCount: 2,
        pendingImageCount: 0,
        localProfileSyncableCount: 0,
        localProfileBookmarkNoteCount: 0,
        localProfilePreferenceCount: 0,
        localProfileImageCount: 0,
        unpreservableImageCount: 0
      })
    ).toBe('non_excerpt_only')
  })

  it('仅缺图片隐私 ack 的图 → image_privacy_only', () => {
    expect(
      footerKindFromComposition({
        pendingPushCount: 0,
        pendingPreferenceCount: 0,
        pendingBookmarkNoteCount: 0,
        pendingImageCount: 0,
        imagePrivacyBlockedImageCount: 3,
        localProfileSyncableCount: 0,
        localProfileBookmarkNoteCount: 0,
        localProfilePreferenceCount: 0,
        localProfileImageCount: 0,
        unpreservableImageCount: 0
      })
    ).toBe('image_privacy_only')
  })

  it('只有未同步摘录 → excerpts_only', () => {
    expect(
      footerKindFromComposition({
        pendingPushCount: 3,
        pendingPreferenceCount: 0,
        pendingBookmarkNoteCount: 0,
        pendingImageCount: 0,
        localProfileSyncableCount: 0,
        localProfileBookmarkNoteCount: 0,
        localProfilePreferenceCount: 0,
        localProfileImageCount: 0,
        unpreservableImageCount: 0
      })
    ).toBe('excerpts_only')
  })

  it('摘录 + 非摘录 → mixed；含隐私挡图 → mixed_image_privacy', () => {
    expect(
      footerKindFromComposition({
        pendingPushCount: 2,
        pendingPreferenceCount: 0,
        pendingBookmarkNoteCount: 1,
        pendingImageCount: 0,
        localProfileSyncableCount: 0,
        localProfileBookmarkNoteCount: 0,
        localProfilePreferenceCount: 0,
        localProfileImageCount: 1,
        unpreservableImageCount: 2
      })
    ).toBe('mixed')
    expect(
      footerKindFromComposition({
        pendingPushCount: 2,
        pendingPreferenceCount: 0,
        pendingBookmarkNoteCount: 0,
        pendingImageCount: 0,
        imagePrivacyBlockedImageCount: 1,
        localProfileSyncableCount: 0,
        localProfileBookmarkNoteCount: 0,
        localProfilePreferenceCount: 0,
        localProfileImageCount: 0,
        unpreservableImageCount: 0
      })
    ).toBe('mixed_image_privacy')
  })
})

describe('resolveSignOutDialogBranch', () => {
  const base: ResolveSignOutDialogBranchInput = {
    syncStatusKnown: true,
    syncStatusLoading: false,
    subscriptionKnown: true,
    subscriptionLoading: false,
    canSync: true,
    syncEnabled: true,
    pendingPushCount: 0,
    localProfileSyncableCount: 0,
    localSyncableCount: 0,
    pendingPreferenceCount: 0,
    pendingBookmarkNoteCount: 0,
    localProfilePreferenceCount: 0,
    localProfileBookmarkNoteCount: 0,
    ...zeroImages
  }

  it('加载中 → loading', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        syncStatusKnown: false,
        syncStatusLoading: true
      })
    ).toEqual({ kind: 'loading' })
  })

  it('未知 → status_unknown', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        syncStatusKnown: false
      })
    ).toEqual({ kind: 'status_unknown' })
  })

  it('Pro 已同步：偏好/附注存在但 pending 0 → all_synced（不触发导出）', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        localSyncableCount: 5,
        pendingPreferenceCount: 0,
        pendingBookmarkNoteCount: 0
      })
    ).toEqual({ kind: 'all_synced', localSyncableCount: 5 })
  })

  it('asset pending 且能同步 → unsynced_can_sync', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        pendingPreferenceCount: 1,
        pendingBookmarkNoteCount: 2
      })
    ).toEqual({ kind: 'unsynced_can_sync', unsyncedCount: 3 })
  })

  it('asset pending 且 Free → unsynced_cannot_sync', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        canSync: false,
        pendingBookmarkNoteCount: 4
      })
    ).toEqual({ kind: 'unsynced_cannot_sync', unsyncedCount: 4 })
  })

  it('localProfile 残留偏好/附注 → 导出分支', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        localProfilePreferenceCount: 1
      })
    ).toEqual({ kind: 'unsynced_cannot_sync', unsyncedCount: 1 })
    expect(
      resolveSignOutDialogBranch({
        ...base,
        localProfileBookmarkNoteCount: 2
      })
    ).toEqual({ kind: 'unsynced_cannot_sync', unsyncedCount: 2 })
  })

  it('无法云保全的账号图 → 导出分支', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        unpreservableImageCount: 3
      })
    ).toEqual({ kind: 'unsynced_cannot_sync', unsyncedCount: 3 })
  })

  it('仅缺图片隐私 ack 的账号图 → 同步后退出（不归导出 localOnly）', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        imagePrivacyBlockedImageCount: 16
      })
    ).toEqual({ kind: 'unsynced_can_sync', unsyncedCount: 16 })
  })

  it('摘录 pending + 能同步 → unsynced_can_sync', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        pendingPushCount: 2
      })
    ).toEqual({ kind: 'unsynced_can_sync', unsyncedCount: 2 })
  })

  it('仅导出分支展示构成明细', () => {
    expect(
      shouldShowSignOutExportComposition({ kind: 'unsynced_cannot_sync', unsyncedCount: 1 })
    ).toBe(true)
    expect(shouldShowSignOutExportComposition({ kind: 'all_synced', localSyncableCount: 0 })).toBe(
      false
    )
    expect(
      shouldShowSignOutExportComposition({ kind: 'unsynced_can_sync', unsyncedCount: 1 })
    ).toBe(false)
  })

  it('订阅 loading 且仅账号 pending → loading（删守卫必红）', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        subscriptionKnown: false,
        subscriptionLoading: true,
        pendingPushCount: 2
      })
    ).toEqual({ kind: 'loading' })
  })

  it('订阅取数失败且仅账号 pending → status_unknown（删守卫必红）', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        subscriptionKnown: false,
        subscriptionLoading: false,
        pendingPushCount: 2
      })
    ).toEqual({ kind: 'status_unknown' })
  })

  it('本机独有 + 账号 pending → 导出并合计警告（删 L213-221 合并必红）', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        canSync: true,
        pendingPushCount: 5,
        localProfileBookmarkNoteCount: 1
      })
    ).toEqual({ kind: 'unsynced_cannot_sync', unsyncedCount: 6 })
  })

  it('本机独有时不因订阅未知阻断导出分支', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        subscriptionKnown: false,
        subscriptionLoading: true,
        localProfileBookmarkNoteCount: 1
      })
    ).toEqual({ kind: 'unsynced_cannot_sync', unsyncedCount: 1 })
  })

  it('仅 localProfileSyncableCount > 0 进导出；accountPendingPreservable 不影响 localOnly', () => {
    expect(
      resolveSignOutDialogBranch({
        ...base,
        canSync: true,
        pendingPushCount: 0,
        localProfileSyncableCount: 3,
        localSyncableCount: 3
      })
    ).toEqual({ kind: 'unsynced_cannot_sync', unsyncedCount: 3 })
  })
})
