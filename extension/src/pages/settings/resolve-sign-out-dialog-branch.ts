/**
 * 退出登录弹窗分支：pending 口径五类计数 + 图片三计数（H 批）。
 * localOnly = localProfile 摘录 + localProfile 偏好/附注 + localProfile 图 + 无法云保全的账号图；
 * 账号 pending（摘录 / 偏好 / 附注 / 可同步图）同类。
 */

export type SignOutDialogBranch =
  | { kind: 'loading' } // 同步或订阅状态加载中（仅当分支判定依赖该状态）
  | { kind: 'status_unknown' } // 取数失败 / 未确认 / 缺计数字段
  | {
      kind: 'all_synced' // 退出相关计数全零（含空库）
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
  /** 账号桶偏好 pending（0|1） */
  pendingPreferenceCount: number
  /** 账号桶附注 pending（N） */
  pendingBookmarkNoteCount: number
  /** localProfile 桶存活偏好（恒 localOnly） */
  localProfilePreferenceCount: number
  /** localProfile 桶存活附注（恒 localOnly） */
  localProfileBookmarkNoteCount: number
  /** 账号桶可云同步、未传完图片 distinct（GET_SYNC_STATUS.pendingImageCount） */
  pendingImageCount: number
  /** 账号桶 ready 图仅缺图片隐私 ack v7（GET_SYNC_STATUS.imagePrivacyBlockedImageCount） */
  imagePrivacyBlockedImageCount: number
  /** localProfile 桶 ready 图 distinct（GET_SYNC_STATUS.localProfileImageCount） */
  localProfileImageCount: number
  /** 账号桶无法云保全的 ready 图（GET_SYNC_STATUS.unpreservableImageCount） */
  unpreservableImageCount: number
  /**
   * @deprecated 三计数之和；缺字段时禁止当作 0（调用方须 syncStatusKnown）
   */
  readyImageCount: number
}

/** 账号侧可走同步保全的 pending 合计（摘录 + 偏好 + 附注 + 可同步图）。 */
export function resolveSignOutAccountPendingCount(input: {
  pendingPushCount: number
  pendingPreferenceCount: number
  pendingBookmarkNoteCount: number
  pendingImageCount: number
  imagePrivacyBlockedImageCount?: number
}): number {
  return (
    Math.max(0, input.pendingPushCount) +
    Math.max(0, input.pendingPreferenceCount) +
    Math.max(0, input.pendingBookmarkNoteCount) +
    Math.max(0, input.pendingImageCount) +
    Math.max(0, input.imagePrivacyBlockedImageCount ?? 0)
  )
}

/**
 * 本机独有、同步保全不了的资产数：
 * localProfile 摘录 + localProfile 偏好/附注 + localProfile 图 + 无法云保全的账号图。
 */
export function resolveSignOutLocalOnlyCount(input: {
  localProfileSyncableCount: number
  localProfilePreferenceCount: number
  localProfileBookmarkNoteCount: number
  localProfileImageCount: number
  unpreservableImageCount: number
}): number {
  return (
    Math.max(0, input.localProfileSyncableCount) +
    Math.max(0, input.localProfilePreferenceCount) +
    Math.max(0, input.localProfileBookmarkNoteCount) +
    Math.max(0, input.localProfileImageCount) +
    Math.max(0, input.unpreservableImageCount)
  )
}

/** 退出相关图片三计数之和（与 deprecated readyImageCount 对账）。 */
export function sumSignOutImageCounts(input: {
  pendingImageCount: number
  imagePrivacyBlockedImageCount?: number
  localProfileImageCount: number
  unpreservableImageCount: number
}): number {
  return (
    Math.max(0, input.pendingImageCount) +
    Math.max(0, input.imagePrivacyBlockedImageCount ?? 0) +
    Math.max(0, input.localProfileImageCount) +
    Math.max(0, input.unpreservableImageCount)
  )
}

/**
 * 导出分支警告条数：本机独有 +（若账号也不能靠同步保全）账号 pending。
 * 同步路径只清账号 pending；本机独有强制导出时一并计入账号 pending，避免漏警告。
 */
export function resolveSignOutExportWarnCount(input: {
  pendingPushCount: number
  pendingPreferenceCount: number
  pendingBookmarkNoteCount: number
  pendingImageCount: number
  localProfileSyncableCount: number
  localProfilePreferenceCount: number
  localProfileBookmarkNoteCount: number
  localProfileImageCount: number
  unpreservableImageCount: number
  /** 账号 pending 是否也能靠同步保全（仅 Pro 且无本机独有时为 true） */
  accountPendingPreservableBySync: boolean
}): number {
  const localOnly = resolveSignOutLocalOnlyCount(input)
  const accountPending = resolveSignOutAccountPendingCount(input)
  if (input.accountPendingPreservableBySync) {
    return localOnly
  }
  return localOnly + accountPending
}

/** 导出分支构成明细的用户可见类别（固定顺序；仅非零入列） */
export type SignOutExportCompositionCategory =
  | 'unsynced_excerpts' // 未同步的摘录 = 账号待同步 + localProfile 可同步摘录
  | 'bookmark_notes' // 书签附注（账号 pending + localProfile 残留）
  | 'written_preferences' // 亲写偏好（账号 pending + localProfile 残留）
  | 'saved_images' // 已保存的图片

export type SignOutExportCompositionPart = {
  category: SignOutExportCompositionCategory
  count: number
}

/**
 * 导出分支警告下的构成明细：只列非零类别，顺序固定。
 * 已保存的图片 = pendingImageCount + localProfileImageCount + unpreservableImageCount。
 * 明细之和须等于 `resolveSignOutExportWarnCount(..., accountPendingPreservableBySync: false)`。
 */
export function resolveSignOutExportComposition(input: {
  pendingPushCount: number
  pendingPreferenceCount: number
  pendingBookmarkNoteCount: number
  pendingImageCount: number
  imagePrivacyBlockedImageCount?: number
  localProfileSyncableCount: number
  localProfilePreferenceCount: number
  localProfileBookmarkNoteCount: number
  localProfileImageCount: number
  unpreservableImageCount: number
}): SignOutExportCompositionPart[] {
  const parts: SignOutExportCompositionPart[] = []
  const unsyncedExcerpts =
    Math.max(0, input.pendingPushCount) + Math.max(0, input.localProfileSyncableCount)
  if (unsyncedExcerpts > 0) {
    parts.push({ category: 'unsynced_excerpts', count: unsyncedExcerpts })
  }
  const bookmarkNotes =
    Math.max(0, input.pendingBookmarkNoteCount) + Math.max(0, input.localProfileBookmarkNoteCount)
  if (bookmarkNotes > 0) {
    parts.push({ category: 'bookmark_notes', count: bookmarkNotes })
  }
  const writtenPreferences =
    Math.max(0, input.pendingPreferenceCount) + Math.max(0, input.localProfilePreferenceCount)
  if (writtenPreferences > 0) {
    parts.push({ category: 'written_preferences', count: writtenPreferences })
  }
  const savedImages = sumSignOutImageCounts(input)
  if (savedImages > 0) {
    parts.push({ category: 'saved_images', count: savedImages })
  }
  return parts
}

/** 构成明细计数之和（与导出警告总数对账用）。 */
export function sumSignOutExportComposition(parts: SignOutExportCompositionPart[]): number {
  return parts.reduce((sum, part) => sum + part.count, 0)
}

/**
 * 是否在退出弹窗渲染构成明细行。
 * 仅导出分支；同步后退出 / 已同步 / 其它状态不占位。
 */
export function shouldShowSignOutExportComposition(branch: SignOutDialogBranch): boolean {
  return branch.kind === 'unsynced_cannot_sync'
}

/**
 * 构成明细尾句三选一（按是否含未同步摘录 / 是否仅有摘录）。
 * 弹窗只渲染对应 i18n；空构成不选尾句。
 */
export type SignOutExportCompositionFooterKind =
  | 'non_excerpt_only' // 无未同步摘录：本机独有 / 未同步偏好附注等
  | 'image_privacy_only' // 无摘录；图片仅缺 v7 ack（可去同步区确认）
  | 'excerpts_only' // 只有未同步摘录：还没有云端副本
  | 'mixed' // 摘录 + 附注/偏好/图片
  | 'mixed_image_privacy' // 摘录/其它 + 含须确认图片隐私的图

export type ResolveSignOutExportCompositionFooterInput = {
  parts: SignOutExportCompositionPart[]
  imagePrivacyBlockedImageCount: number
  unpreservableImageCount: number
  localProfileImageCount: number
  pendingImageCount: number
}

export function resolveSignOutExportCompositionFooterKind(
  input: ResolveSignOutExportCompositionFooterInput
): SignOutExportCompositionFooterKind | null {
  const parts = input.parts
  if (parts.length === 0) {
    return null
  }
  const hasUnsyncedExcerpts = parts.some(part => part.category === 'unsynced_excerpts')
  const hasNonExcerpt = parts.some(part => part.category !== 'unsynced_excerpts')
  const privacyBlockedImages = Math.max(0, input.imagePrivacyBlockedImageCount)
  const savedImageParts = parts.filter(part => part.category === 'saved_images')
  const savedImageTotal = savedImageParts.reduce((sum, part) => sum + part.count, 0)
  const onlyPrivacyBlockedAccountImages =
    privacyBlockedImages > 0 &&
    input.pendingImageCount === 0 &&
    input.localProfileImageCount === 0 &&
    input.unpreservableImageCount === 0 &&
    savedImageTotal === privacyBlockedImages

  if (!hasUnsyncedExcerpts) {
    if (onlyPrivacyBlockedAccountImages && savedImageTotal > 0) {
      return 'image_privacy_only'
    }
    return 'non_excerpt_only'
  }
  if (!hasNonExcerpt) {
    return 'excerpts_only'
  }
  if (privacyBlockedImages > 0) {
    return 'mixed_image_privacy'
  }
  return 'mixed'
}

/** 由 pending 口径计数映射退出弹窗唯一可见分支。 */
export function resolveSignOutDialogBranch(
  input: ResolveSignOutDialogBranchInput
): SignOutDialogBranch {
  if (input.syncStatusLoading && !input.syncStatusKnown) {
    return { kind: 'loading' }
  }
  if (!input.syncStatusKnown) {
    return { kind: 'status_unknown' }
  }

  const accountPending = resolveSignOutAccountPendingCount(input)
  const localOnly = resolveSignOutLocalOnlyCount(input)

  // 本机独有：同步保全不了 → 一律导出（不依赖订阅）
  if (localOnly > 0) {
    return {
      kind: 'unsynced_cannot_sync',
      unsyncedCount: resolveSignOutExportWarnCount({
        ...input,
        accountPendingPreservableBySync: false
      })
    }
  }

  // 仅账号待同步（摘录 / 偏好 / 附注 / 可同步图）：分支依赖订阅
  if (accountPending > 0) {
    if (input.subscriptionLoading && !input.subscriptionKnown) {
      return { kind: 'loading' }
    }
    if (!input.subscriptionKnown) {
      return { kind: 'status_unknown' }
    }
    if (input.canSync) {
      return { kind: 'unsynced_can_sync', unsyncedCount: accountPending }
    }
    return {
      kind: 'unsynced_cannot_sync',
      unsyncedCount: accountPending
    }
  }

  return {
    kind: 'all_synced',
    localSyncableCount: Math.max(0, input.localSyncableCount)
  }
}
