/**
 * 退出登录弹窗分支：五类计数。
 * 本机独有 = localProfile 可同步摘录 + 书签附注 + 亲写偏好 + ready 图片；
 * 任一非零 → 导出后退出（同步保全不了）。
 */

export type SignOutDialogBranch =
  | { kind: 'loading' } // 同步或订阅状态加载中（仅当分支判定依赖该状态）
  | { kind: 'status_unknown' } // 取数失败 / 未确认
  | {
      kind: 'all_synced' // 五类计数全零（含空库）
      /** 展示用：本机可同步摘录总数；0 = 空库文案 */
      localSyncableCount: number
    }
  | {
      kind: 'unsynced_can_sync' // 仅账号待同步且能同步 → 同步后退出
      unsyncedCount: number
    }
  | {
      kind: 'unsynced_cannot_sync' // 须导出保全（本机独有 / 或账号待同步但不能同步）
      unsyncedCount: number
    }

export type ResolveSignOutDialogBranchInput = {
  /** 本机同步计数是否已成功取到（远端未知仍可 true） */
  syncStatusKnown: boolean
  /** 同步状态是否处于加载中 */
  syncStatusLoading: boolean
  /** 订阅状态是否已成功取到 */
  subscriptionKnown: boolean
  /** 订阅是否处于加载中 */
  subscriptionLoading: boolean
  /** 当前账号是否具备云同步能力（Pro 有效） */
  canSync: boolean
  /** 同步开关是否已开（同步后退出路径复用隐私同意时用） */
  syncEnabled: boolean
  /** 账号桶待上云摘录数（GET_SYNC_STATUS.pendingPushCount） */
  pendingPushCount: number
  /** localProfile 桶可云同步摘录数（GET_SYNC_STATUS.localProfileSyncableCount） */
  localProfileSyncableCount: number
  /** 本机可云同步摘录总数（兼容展示；all_synced 空库判定用） */
  localSyncableCount: number
  /** 用户亲写附注的书签条数（不上云） */
  bookmarkNoteCount: number
  /** 亲写偏好段数（不上云；派生芯片不计） */
  localOnlyPreferenceCount: number
  /** ready 图片 distinct blob 数（不上云） */
  readyImageCount: number
}

/**
 * 本机独有、同步保全不了的资产数：
 * localProfile 摘录 + 书签附注 + 亲写偏好 + ready 图片。
 */
export function resolveSignOutLocalOnlyCount(input: {
  localProfileSyncableCount: number
  bookmarkNoteCount: number
  localOnlyPreferenceCount: number
  readyImageCount: number
}): number {
  return (
    Math.max(0, input.localProfileSyncableCount) +
    Math.max(0, input.bookmarkNoteCount) +
    Math.max(0, input.localOnlyPreferenceCount) +
    Math.max(0, input.readyImageCount)
  )
}

/**
 * 导出分支警告条数：本机独有 +（若账号也不能靠同步保全）账号待同步。
 * 同步路径只清 pending；本机独有强制导出时一并计入账号 pending，避免漏警告。
 */
export function resolveSignOutExportWarnCount(input: {
  pendingPushCount: number
  localProfileSyncableCount: number
  bookmarkNoteCount: number
  localOnlyPreferenceCount: number
  readyImageCount: number
  /** 账号 pending 是否也能靠同步保全（仅 Pro 且无本机独有时为 true） */
  accountPendingPreservableBySync: boolean
}): number {
  const localOnly = resolveSignOutLocalOnlyCount(input)
  const accountPending = Math.max(0, input.pendingPushCount)
  if (input.accountPendingPreservableBySync) {
    return localOnly
  }
  return localOnly + accountPending
}

/** 由五类计数映射退出弹窗唯一可见分支。 */
export function resolveSignOutDialogBranch(
  input: ResolveSignOutDialogBranchInput
): SignOutDialogBranch {
  if (input.syncStatusLoading && !input.syncStatusKnown) {
    return { kind: 'loading' }
  }
  if (!input.syncStatusKnown) {
    return { kind: 'status_unknown' }
  }

  const pending = Math.max(0, input.pendingPushCount)
  const localOnly = resolveSignOutLocalOnlyCount(input)

  // 本机独有：同步保全不了 → 一律导出（不依赖订阅）
  if (localOnly > 0) {
    return {
      kind: 'unsynced_cannot_sync',
      unsyncedCount: resolveSignOutExportWarnCount({
        pendingPushCount: pending,
        localProfileSyncableCount: input.localProfileSyncableCount,
        bookmarkNoteCount: input.bookmarkNoteCount,
        localOnlyPreferenceCount: input.localOnlyPreferenceCount,
        readyImageCount: input.readyImageCount,
        accountPendingPreservableBySync: false
      })
    }
  }

  // 仅账号待同步：分支依赖订阅
  if (pending > 0) {
    if (input.subscriptionLoading && !input.subscriptionKnown) {
      return { kind: 'loading' }
    }
    if (!input.subscriptionKnown) {
      return { kind: 'status_unknown' }
    }
    if (input.canSync) {
      return { kind: 'unsynced_can_sync', unsyncedCount: pending }
    }
    return {
      kind: 'unsynced_cannot_sync',
      unsyncedCount: pending
    }
  }

  return {
    kind: 'all_synced',
    localSyncableCount: Math.max(0, input.localSyncableCount)
  }
}
