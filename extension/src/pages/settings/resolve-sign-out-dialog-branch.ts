/**
 * 退出登录弹窗分支：仅由真实同步状态推导；未知态禁止按已同步处理。
 */

export type SignOutDialogBranch =
  | { kind: 'loading' } // 同步状态加载中
  | { kind: 'status_unknown' } // 取数失败 / 未确认
  | {
      kind: 'all_synced' // 无可失本地独有摘录（含空库）
      /** 本机可同步摘录总数；0 = 空库文案 */
      localSyncableCount: number
    }
  | {
      kind: 'unsynced_can_sync' // 有未同步且账号能同步（Pro）
      unsyncedCount: number
    }
  | {
      kind: 'unsynced_cannot_sync' // 有未同步且不能同步（Free / 订阅到期）
      unsyncedCount: number
    }

export type ResolveSignOutDialogBranchInput = {
  /** 同步状态是否已成功取到 */
  syncStatusKnown: boolean
  /** 同步状态是否处于加载中 */
  syncStatusLoading: boolean
  /** 当前账号是否具备云同步能力（Pro 有效） */
  canSync: boolean
  /** 同步开关是否已开 */
  syncEnabled: boolean
  /** 账号桶待上云摘录数（GET_SYNC_STATUS.pendingPushCount） */
  pendingPushCount: number
  /** 本机可云同步摘录数（GET_SYNC_STATUS.localSyncableCount） */
  localSyncableCount: number
  /**
   * 用户亲写附注的书签条数（本机标注层；不上云）。
   * 计入未同步警告与导出；不计入「摘录已同步」空口。
   */
  bookmarkNoteCount: number
}

/**
 * 未同步条数：复用既有 sync 口径（pending / localSyncable）+ 书签附注。
 * 已开同步 → pendingPush；未开 / 不能同步 → localSyncable。
 */
export function resolveSignOutUnsyncedCount(input: {
  canSync: boolean
  syncEnabled: boolean
  pendingPushCount: number
  localSyncableCount: number
  bookmarkNoteCount: number
}): number {
  const excerptUnsynced =
    input.canSync && input.syncEnabled
      ? Math.max(0, input.pendingPushCount)
      : Math.max(0, input.localSyncableCount)
  return excerptUnsynced + Math.max(0, input.bookmarkNoteCount)
}

/** 由同步事实映射退出弹窗唯一可见分支。 */
export function resolveSignOutDialogBranch(
  input: ResolveSignOutDialogBranchInput
): SignOutDialogBranch {
  if (input.syncStatusLoading && !input.syncStatusKnown) {
    return { kind: 'loading' }
  }
  if (!input.syncStatusKnown) {
    return { kind: 'status_unknown' }
  }

  const unsyncedCount = resolveSignOutUnsyncedCount(input)
  if (unsyncedCount <= 0) {
    return {
      kind: 'all_synced',
      localSyncableCount: Math.max(0, input.localSyncableCount)
    }
  }
  if (input.canSync) {
    return { kind: 'unsynced_can_sync', unsyncedCount }
  }
  return { kind: 'unsynced_cannot_sync', unsyncedCount }
}
