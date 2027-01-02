import { z } from 'zod'

import { FORCE_FRESH_REASONS } from '@/core/data-service/force-fresh-reason'
import type { AccountBinding } from '@/core/identity/local-profile'
import type { SubscriptionSnapshot } from '@/core/identity/subscription-snapshot'
import type { SyncPrefs } from '@/core/identity/sync-prefs'
import type { MemoryItem } from '@/core/memory/memory-item'
import type { BackgroundMessageScope } from '@/core/messaging/constants'
import type { MemoryNoteRecord, MemoryNotesMeta } from '@/core/dreaming/memory-notes-types'

/** 账户 / 同步面向 UI 的稳定错误码。 */
export const AccountSyncErrorCodeSchema = z.enum([
  'AUTH_NOT_CONFIGURED', // 未配置 Supabase
  'AUTH_SIGN_IN_FAILED', // 登录失败
  'AUTH_SIGN_OUT_FAILED', // 登出失败
  'AUTH_STATE_READ_FAILED', // 读取登录态失败
  'AUTH_PROFILE_REFRESH_FAILED', // 刷新头像/资料失败
  'SYNC_NOT_AUTHENTICATED', // 未登录无法同步
  'SYNC_PRO_REQUIRED', // 云同步需有效 Pro
  'SYNC_STATUS_FAILED', // 同步状态失败
  'SYNC_PREFS_UPDATE_FAILED', // 更新同步偏好失败
  'SYNC_REPLACE_LOCAL_FAILED', // 本机覆盖云端失败
  'SYNC_REPLACE_LOCAL_EMPTY', // 本机空库禁止盖云
  'SYNC_REPLACE_REMOTE_FAILED', // 云端覆盖本机失败
  'SYNC_MERGE_FAILED', // 本机与云端并集合并失败
  'SYNC_INCREMENTAL_FAILED', // 增量/定时同步失败
  'SYNC_INCREMENTAL_OFFLINE', // 增量同步时浏览器离线
  'SYNC_PULL_LIMIT_EXCEEDED', // 遗留：旧 Worker 全库超限 413；现行 pull 已改游标分页，不再发出
  'SYNC_PULL_COUNT_MISMATCH', // 拉取条数与服务端 count 不一致
  'PRIVACY_NOTICE_REQUIRED', // 开同步前须确认隐私说明
  'PRIVACY_ACK_FAILED', // 确认隐私说明失败
  'CLOUD_DELETE_FAILED', // 删除云端记忆失败
  'ACCOUNT_DELETE_FAILED', // 删除账号失败
  'LOCAL_EXPORT_FAILED', // 导出本机记忆失败
  'LOCAL_CLEAR_FAILED', // 清除本机记忆失败
  'LOCAL_RECALL_ADAPTATION_CLEAR_FAILED', // 清除本机 Recall 适应信号失败
  'LOGIN_MIGRATION_STATUS_FAILED', // 读取登录迁移门闸失败
  'LOGIN_MIGRATION_FAILED', // 执行登录迁移（导入/导出/删除）失败
  'SUBSCRIPTION_STATUS_FAILED', // 拉取订阅状态失败
  'MCP_REMOTE_UPDATE_FAILED', // 同步 MCP 开关到云端失败
  'ACCOUNT_DEVICES_FAILED', // 设备列表 / 改名 / 撤销失败
  'ACCOUNT_DEVICES_NOT_SIGNED_IN', // 未正式登录不可管设备
  'BILLING_PORTAL_FAILED', // 打开 Dodo portal 失败
  'BILLING_PORTAL_NOT_PRO', // 非 Pro 不可开 portal
  'PREFERRED_NAME_NOT_SIGNED_IN', // 无设备会话不可读写称呼
  'PREFERRED_NAME_UPDATE_FAILED' // 称呼读写失败
])

export type AccountSyncErrorCode = z.infer<typeof AccountSyncErrorCodeSchema>

/**
 * 退出登录对本机 Memory 的处理策略（ADR-018）。
 * 用户主动退出默认 `clear_local`（清本机账号资料）；
 * `keep_local` / `flush_then_keep` 仅保留给设备撤销等非用户主动路径。
 */
export const AuthSignOutModeSchema = z.enum([
  'keep_local', // 设备撤销等：账号桶全量回迁本地档后退出；opt-in 可删摘录
  'flush_then_keep', // 先 flush 摘录上云，再同 keep_local 回迁（失败不退出）
  'clear_local' // 用户主动退出默认：整机清空本机账号资料后退出（不回迁）
])

export type AuthSignOutMode = z.infer<typeof AuthSignOutModeSchema>

export type AuthSignInMessage = {
  scope: BackgroundMessageScope
  type: 'AUTH_SIGN_IN'
}

export type AuthSignInResponse =
  | {
      ok: true
      /** 已打开官网登录页；真正绑定靠 external handoff */
      openedWebsite: true
    }
  | {
      ok: false
      errorCode: AccountSyncErrorCode
      error?: string
    }

/** AUTH_SIGN_OUT payload */
export const AuthSignOutPayloadSchema = z.object({
  mode: AuthSignOutModeSchema,
  /**
   * true = 旧口径 A：删账号桶摘录、书签回迁；
   * false / 缺省 = 全量回迁（与 clear_local 不同）。
   */
  deleteLocalExcerpts: z.boolean().optional()
})

export type AuthSignOutPayload = z.infer<typeof AuthSignOutPayloadSchema>

export function parseAuthSignOutPayload(value: unknown): AuthSignOutPayload {
  return AuthSignOutPayloadSchema.parse(value)
}

export type AuthSignOutMessage = {
  scope: BackgroundMessageScope
  type: 'AUTH_SIGN_OUT'
  payload: AuthSignOutPayload
}

export type AuthSignOutResponse =
  | {
      ok: true
      mode: AuthSignOutMode
      /** 本机从账号桶删除的条数（仅 deleteLocalExcerpts / clear_local 等） */
      clearedCount: number
      /** flush_then_keep 时写入云端的条数；其它模式为 0 */
      syncedCount: number
      /** keep / flush_then_keep：回迁到本地档的条数（书签 + 摘录） */
      releasedToLocalCount: number
    }
  | {
      ok: false
      errorCode: AccountSyncErrorCode
      error?: string
      /**
       * flush_then_keep 同步失败且尚未退出。
       * UI 应展示真实原因，并提供「先导出备份」与「仍退出」。
       */
      flushFailed?: true
    }

/** 登录迁移门闸动作。 */
export const LoginMigrationActionSchema = z.enum([
  'import', // 导入摘录（+ 本地档书签本机归属）到当前账号
  'export', // 导出未归属摘录 JSON
  'delete' // 删除未归属摘录
])

export type LoginMigrationAction = z.infer<typeof LoginMigrationActionSchema>

/** 门闸推荐主按钮：全部源 local/anonymous → import；任一 account/unknown → export。 */
export const LoginMigrationRecommendedActionSchema = z.enum(['import', 'export'])

export type LoginMigrationRecommendedAction = z.infer<typeof LoginMigrationRecommendedActionSchema>

export type GetLoginMigrationStatusMessage = {
  scope: BackgroundMessageScope
  type: 'GET_LOGIN_MIGRATION_STATUS'
}

export type GetLoginMigrationStatusResponse =
  | {
      ok: true
      pending: boolean
      excerptCount: number
      sourceOwnerIds: string[]
      bookmarkCount: number
      /** 推荐动作：全部源 local/anonymous → import；任一 account/unknown → export */
      recommendedAction: LoginMigrationRecommendedAction
    }
  | {
      ok: false
      errorCode: AccountSyncErrorCode
      error?: string
    }

export type ResolveLoginMigrationMessage = {
  scope: BackgroundMessageScope
  type: 'RESOLVE_LOGIN_MIGRATION'
  payload: {
    action: LoginMigrationAction
  }
}

export type ResolveLoginMigrationResponse =
  | {
      ok: true
      action: 'import'
      importedExcerpts: number
      remappedLocalBookmarks: number
    }
  | {
      ok: true
      action: 'export'
      /** 主源 owner（多源=collect 序首位）。 */
      ownerId: string
      items: MemoryItem[]
      /** Dreaming L3 命题（与 EXPORT_LOCAL_MEMORY 同构）。 */
      memoryNotes: MemoryNoteRecord[]
      /** L3 meta（多源已合并命中/编译累计并重置游标；无则为 null）。 */
      memoryNotesMeta: MemoryNotesMeta | null
      /** 本次导出覆盖的全部源桶。 */
      sourceOwnerIds: string[]
      /** v2：亲写偏好（各源桶合并）。 */
      preferences: unknown[]
      /** v2：画像事实（各源桶合并）。 */
      portraitFacts: unknown[]
      /** v2：画像墓碑（各源桶合并）。 */
      portraitTombstones: unknown[]
    }
  | {
      ok: true
      action: 'delete'
      deletedCount: number
    }
  | {
      ok: false
      errorCode: AccountSyncErrorCode
      error?: string
    }

export type GetAuthStateMessage = {
  scope: BackgroundMessageScope
  type: 'GET_AUTH_STATE'
}

export type GetAuthStateResponse =
  | {
      ok: true
      signedIn: boolean
      binding: AccountBinding | null
      email?: string
      avatarUrl?: string
      displayName?: string
      /**
       * 账号称呼缓存（profiles.preferred_name）。
       * 空/缺省=无称呼；禁止用 displayName 兜底。
       */
      preferredName?: string
      /**
       * 是否持有安装级试用令牌（无 userId；非账号）。
       * 未登录时用于 Settings / 身份签呈现试用额度。
       */
      hasInstallTrialToken?: boolean
      /** Turnstile 曾失败（试用签发），等待自愈重试 */
      turnstileCaptchaRetryNeeded?: boolean
      turnstileCaptchaFailureReason?: 'timeout' | 'unreachable'
      turnstileCaptchaRetryAt?: string
      /** 未登录且尚无试用令牌（准备中） */
      trialTokenPending?: boolean
      syncPrefs: SyncPrefs
    }
  | {
      ok: false
      errorCode: AccountSyncErrorCode
      error?: string
    }

/** 从 Supabase getUser 刷新本机 session 的头像 / 展示名（非热路径）。 */
/** Side Panel：准备阶段补触发试用令牌（fire-and-forget）。 */
export type EnsureTrialTokenBackgroundMessage = {
  scope: BackgroundMessageScope
  type: 'ENSURE_TRIAL_TOKEN_BACKGROUND'
}

export type EnsureTrialTokenBackgroundResponse =
  | { ok: true }
  | {
      ok: false
      errorCode: AccountSyncErrorCode
      error?: string
    }

export type RefreshAuthProfileMessage = {
  scope: BackgroundMessageScope
  type: 'REFRESH_AUTH_PROFILE'
}

export type RefreshAuthProfileResponse =
  | {
      ok: true
      email?: string
      avatarUrl?: string
      displayName?: string
    }
  | {
      ok: false
      errorCode: AccountSyncErrorCode
      error?: string
    }

export type GetSyncStatusMessage = {
  scope: BackgroundMessageScope
  type: 'GET_SYNC_STATUS'
  /**
   * 可选：Settings 本机/远端拆分。
   * `includeRemote: false` → 只聚合本机计数，零网络；缺省 true 兼容旧调用。
   */
  payload?: {
    includeRemote?: boolean // 是否拉云端 status；false=本机零网络
  }
}

export type GetSyncStatusResponse =
  | {
      ok: true
      signedIn: boolean
      syncEnabled: boolean
      localCount: number
      /** 当前账号 ownerId 下云同步面未回收软删墓碑数（开同步四象限判定用，防全删复活） */
      localTombstoneCount?: number
      /** 当前账号 ownerId 下未软删条数（退出对话框用） */
      accountOwnerCount: number
      /** 本机 localProfileId 下未软删条数（退出对话框用） */
      localProfileOwnerCount: number
      remoteCount: number
      latestRemoteUpdatedAt: string | null
      /** 上次成功增量 pull 水位 */
      lastPulledAt?: string
      /** 上次成功增量 push 水位 */
      lastPushedAt?: string
      /** 是否已确认当前隐私说明版本（开同步门禁） */
      privacyNoticeAcked: boolean
      /**
       * 账号 owner 待上云摘录数（ADR-017；相对 lastPushedAt **严格大于**；书签不计；待推软删墓碑计入）。
       * 未登录时为 0。
       */
      pendingPushCount: number
      /**
       * 本机仍有可清残留（偏好 / 孤儿桶等），即使活跃 memory_items 为 0。
       * 清设备按钮启用判定用；不改三分计数构成。
       */
      hasClearableLocalResidue: boolean
      /**
       * 本机全部可云同步摘录数（账号 owner + localProfile 两桶；书签/软删不计）。
       * 兼容既有消费者；退出分支请用三分计数字段。
       */
      localSyncableCount: number
      /**
       * localProfile 桶可云同步摘录数（书签/软删不计）。
       * 与账号桶同 id 时不重复计（sameOwner 时为 0）。
       */
      localProfileSyncableCount: number
      /**
       * @deprecated 存在计数（两桶亲写附注线索/标注层合计）；不作退出分支。
       * 退出 / 清数据请用 pendingBookmarkNoteCount + localProfileBookmarkNoteCount。
       */
      bookmarkNoteCount: number
      /**
       * @deprecated 存在计数（两桶亲写偏好段合计）；不作退出分支。
       * 退出 / 清数据请用 pendingPreferenceCount + localProfilePreferenceCount。
       */
      localOnlyPreferenceCount: number
      /**
       * 账号桶偏好 pending（0|1；相对 assetLastPushedAt；blocked 时存活不得当已同步）。
       * 与 pendingPushCount 同类：能同步 → unsynced_can_sync；不能 → 导出分支。
       */
      pendingPreferenceCount: number
      /**
       * 账号桶附注 pending（N；相对 assetLastPushedAt；无水位存活全计、墓碑不计）。
       * 与 pendingPushCount 同类。
       */
      pendingBookmarkNoteCount: number
      /**
       * localProfile 桶存活偏好段数（同步通道只认账号桶 → 恒 localOnly）。
       * 同 owner 时为 0（不与账号桶重复）。
       */
      localProfilePreferenceCount: number
      /**
       * localProfile 桶存活附注条数（恒 localOnly；同 owner 时为 0）。
       */
      localProfileBookmarkNoteCount: number
      /**
       * 账号桶可云同步、未传完 ready 图 distinct sha256（cloud_pending 不计）。
       * 退出 pending 口径；与 pendingPushCount 同类。
       */
      pendingImageCount: number
      /**
       * 账号桶 ready 图仅缺图片隐私 ack v7；退出分支与 pending 同类（可同步保全）。
       */
      imagePrivacyBlockedImageCount: number
      /** localProfile 桶 ready 图 distinct；恒 localOnly。 */
      localProfileImageCount: number
      /**
       * 账号桶 ready 图因未开同步 / 配额 / 非 Pro / 死信等无法云保全（不含仅缺图片 ack）。
       */
      unpreservableImageCount: number
      /**
       * @deprecated H 批改用三计数；值 = pending + localProfile + unpreservable 之和。
       * 缺字段禁止 UI 填 0 当已同步。
       */
      readyImageCount: number
      /** 图片字节隐私 ack ≥ v7（文本 / asset 仍用 privacyNoticeAcked ≥ v6）。 */
      imagePrivacyNoticeAcked?: boolean
      /** 媒体字节待上传 distinct sha 数（F 批上传面）。 */
      mediaUploadPendingCount?: number
      mediaUploadFailedCount?: number
      mediaUploadLocalOnlyCount?: number
      mediaUploadSyncedCount?: number
      /** IMAGE_PRIVACY_NOT_ACKED | MEDIA_QUOTA_EXCEEDED — 配额 / 未 ack 时状态面明示 */
      mediaUploadBlockCode?: string | null
      /**
       * 远端同步状态未知（token / 远端探测失败）；本机计数仍有效。
       * 缺省 / false = 远端已取到或未登录无需远端。
       */
      remoteStatusUnknown?: boolean
      /**
       * 本轮刻意跳过远端（includeRemote=false）；调用方保留既有 remoteCount，勿当 unknown。
       */
      remoteSkipped?: boolean
      /**
       * 亲写偏好首次对齐并集超 20000：asset 水位未推进（I1）；摘录同步照跑。
       * 非计数口径；批 B 明示面用。
       */
      assetPreferenceMergeBlocked?: boolean
      /**
       * 增量 push 死信条数（确定性拒绝隔离；条目仍在本机）。
       * 复用 Settings 同步状态面明示；0 / 缺省 = 无死信。
       */
      pushDeadLetterCount?: number
      /**
       * 死信条目定位（最多若干 id，供 Settings 明示；P1-09）。
       * 与 pushDeadLetterCount 同现；缺省 = 无样本。
       */
      pushDeadLetterIds?: string[]
    }
  | {
      ok: false
      errorCode: AccountSyncErrorCode
      error?: string
    }

export type SetSyncEnabledMessage = {
  scope: BackgroundMessageScope
  type: 'SET_SYNC_ENABLED'
  payload: {
    enabled: boolean
  }
}

export type SetSyncEnabledResponse =
  | {
      ok: true
      syncPrefs: SyncPrefs
      localCount: number
      remoteCount: number
    }
  | {
      ok: false
      errorCode: AccountSyncErrorCode
      error?: string
    }

/** 同步只读 MCP 开关到 Worker（KV；供云端 /api/mcp 门禁）。 */
export type SetMcpReadOnlyMessage = {
  scope: BackgroundMessageScope
  type: 'SET_MCP_READ_ONLY'
  payload: {
    enabled: boolean
  }
}

export type SetMcpReadOnlyResponse =
  | { ok: true; enabled: boolean }
  | {
      ok: false
      errorCode: AccountSyncErrorCode
      error?: string
    }

/** 手动触发一次增量云同步（定时闹钟同路径）。 */
export type RunIncrementalMemorySyncMessage = {
  scope: BackgroundMessageScope
  type: 'RUN_INCREMENTAL_MEMORY_SYNC'
  /** 退出同步后清空：增量成功后阻塞冲刷媒体上传队列。 */
  payload?: {
    flushMediaUploadForSignOut?: boolean
    /** UI「立即同步」/ 退出同步：清除媒体上传 mediaPushBackoff，避免静默空队列。 */
    userInitiated?: boolean
  }
}

export type RunIncrementalMemorySyncResponse =
  | {
      ok: true
      pulled: number
      pushed: number
      mergedLocal: number
      /** 缺失 = 水位未建立（零成功不得墙钟兜底） */
      lastPulledAt?: string
      lastPushedAt?: string
    }
  | {
      ok: false
      errorCode: AccountSyncErrorCode
      error?: string
    }

/** 本机盖云对齐结果（仅 SET_SYNC_ENABLED 内部调用；无对外 message type）。 */
export type SyncReplaceWithLocalResponse =
  | {
      ok: true
      written: number
      backupId: string
    }
  | {
      ok: false
      errorCode: AccountSyncErrorCode
      error?: string
    }

/** 云盖本机对齐结果（仅 SET_SYNC_ENABLED 内部调用；无对外 message type）。 */
export type SyncReplaceWithRemoteResponse =
  | {
      ok: true
      written: number
    }
  | {
      ok: false
      errorCode: AccountSyncErrorCode
      error?: string
    }

/** 确认当前版本隐私说明（开同步门禁）。 */
export type AckPrivacyNoticeMessage = {
  scope: BackgroundMessageScope
  type: 'ACK_PRIVACY_NOTICE'
}

export type AckPrivacyNoticeResponse =
  | {
      ok: true
      privacyNoticeAcked: true
      imagePrivacyNoticeAcked: true
      noticeAckedAt: string
    }
  | {
      ok: false
      errorCode: AccountSyncErrorCode
      error?: string
    }

/** 删除云端全部 Memory（默认不动本机）。 */
export type DeleteCloudMemoryMessage = {
  scope: BackgroundMessageScope
  type: 'DELETE_CLOUD_MEMORY'
}

export type DeleteCloudMemoryResponse =
  | {
      ok: true
      deletedItems: number
      deletedBackups: number
    }
  | {
      ok: false
      errorCode: AccountSyncErrorCode
      error?: string
    }

/**
 * 删除账号：云端 Memory + Auth 注销 + 本机当前 accountId 桶 + 退登。
 * 不动 localProfileId 身份。
 */
export type DeleteAccountMessage = {
  scope: BackgroundMessageScope
  type: 'DELETE_ACCOUNT'
}

export type DeleteAccountResponse =
  | {
      ok: true
      deletedItems: number
      deletedBackups: number
      clearedLocalCount: number
    }
  | {
      ok: false
      errorCode: AccountSyncErrorCode
      error?: string
    }

/** 导出当前 owner 本机全部 Memory（含软删），供设置页下载 JSON。 */
export type ExportLocalMemoryMessage = {
  scope: BackgroundMessageScope
  type: 'EXPORT_LOCAL_MEMORY'
}

export type ExportLocalMemoryResponse =
  | {
      ok: true
      ownerId: string
      items: MemoryItem[]
      /** Dreaming L3 命题（Backup 须含；ADR-022）。 */
      memoryNotes: MemoryNoteRecord[]
      /** L3 meta（从未编译过则为 null）。 */
      memoryNotesMeta: MemoryNotesMeta | null
      /** v2：亲写偏好（可空数组）。 */
      preferences?: unknown[]
      /** 书签附注 annotation（与页面侧 assemble 同构；仅存活）。 */
      bookmarkNoteAnnotations?: unknown[]
      /** 附注时间轴节点（含墓碑语义；可空数组）。 */
      noteEntries?: unknown[]
      /** v2：画像事实（可空数组）。 */
      portraitFacts?: unknown[]
      /** v2：画像墓碑（可空数组）。 */
      portraitTombstones?: unknown[]
    }
  | {
      ok: false
      errorCode: AccountSyncErrorCode
      error?: string
    }

/**
 * 清除当前 owner 本机全部 Memory（硬清 IndexedDB 行）。
 * 不得改写 Chrome 原生书签；成功后关书签灌库；若同步开着则关同步。
 */
export type ClearLocalMemoryMessage = {
  scope: BackgroundMessageScope
  type: 'CLEAR_LOCAL_MEMORY'
}

export type ClearLocalMemoryResponse =
  | {
      ok: true
      ownerId: string
      clearedCount: number
      /** 是否因此关闭了书签灌库 */
      bookmarkIngestDisabled: true
      /** 是否因此关闭了云同步 */
      syncDisabled: boolean
    }
  | {
      ok: false
      errorCode: AccountSyncErrorCode
      error?: string
    }

/**
 * 仅清除本机 Recall 适应信号（Outcome 对 + TTE 环）。
 * 不删 Memory、不改条目 openCount、不关灌库/同步。
 */
export type ClearLocalRecallAdaptationMessage = {
  scope: BackgroundMessageScope
  type: 'CLEAR_LOCAL_RECALL_ADAPTATION'
}

export type ClearLocalRecallAdaptationResponse =
  | {
      ok: true
      /** 是否已清 Outcome 对键 */
      outcomePairsCleared: true
      /** 是否已清 TTE 遥测环 */
      telemetryCleared: true
    }
  | {
      ok: false
      errorCode: AccountSyncErrorCode
      error?: string
    }

/** 读取本机订阅快照（可顺带刷新）。 */
export type GetSubscriptionStatusMessage = {
  scope: BackgroundMessageScope
  type: 'GET_SUBSCRIPTION_STATUS'
  payload?: {
    /** true 时强制打 Worker；默认先读缓存，无缓存再拉。 */
    refresh?: boolean
    /** force 原因（闭集）；缺省且 refresh 时按 user_explicit_retry */
    forceReason?:
      | 'user_explicit_retry'
      | 'post_checkout_return'
      | 'billing_portal_return'
      | 'sensitive_gate_check'
      | 'auth_401_recovery'
      | 'mutation_reconcile'
    /** true → Worker `?reconcile=1`（结账 / portal 返回） */
    reconcile?: boolean
  }
}

export type GetSubscriptionStatusResponse =
  | {
      ok: true
      snapshot: SubscriptionSnapshot
      /** 官网定价页；未登录时 null */
      upgradeUrl: string | null
      /** 官网账户页（遗留 manage 入口；扩展内改走 portal） */
      manageUrl: string | null
    }
  | {
      ok: false
      errorCode: AccountSyncErrorCode
      error?: string
    }

/** 设置页设备列表行。 */
export type AccountDeviceListItem = {
  deviceId: string
  name: string
  platform: string
  lastSeenAt: string
  createdAt: string
  extensionId: string | null
  browserVersion: string | null
  /** 是否为本扩展当前 device session */
  isCurrent: boolean
}

/** 列出本账号设备（正式登录）。 */
export type ListAccountDevicesMessage = {
  scope: BackgroundMessageScope
  type: 'LIST_ACCOUNT_DEVICES'
}

export type ListAccountDevicesResponse =
  | {
      ok: true
      devices: AccountDeviceListItem[]
      currentDeviceId: string | null
    }
  | {
      ok: false
      errorCode: AccountSyncErrorCode
      error?: string
    }

/** 改设备显示名。 */
export type RenameAccountDeviceMessage = {
  scope: BackgroundMessageScope
  type: 'RENAME_ACCOUNT_DEVICE'
  payload: {
    deviceId: string
    name: string
  }
}

export type RenameAccountDeviceResponse =
  | {
      ok: true
      device: AccountDeviceListItem
    }
  | {
      ok: false
      errorCode: AccountSyncErrorCode
      error?: string
    }

/** 撤销其它设备（不得撤当前设备；当前设备走退出）。 */
export type RevokeAccountDeviceMessage = {
  scope: BackgroundMessageScope
  type: 'REVOKE_ACCOUNT_DEVICE'
  payload: {
    deviceId: string
  }
}

export type RevokeAccountDeviceResponse =
  | {
      ok: true
      revokedDeviceId: string
    }
  | {
      ok: false
      errorCode: AccountSyncErrorCode
      error?: string
    }

/** 拉取账号称呼（经 account.context；热快照零网络）。 */
export type GetPreferredNameMessage = {
  scope: BackgroundMessageScope
  type: 'GET_PREFERRED_NAME'
  payload?: {
    refresh?: boolean
    forceReason?:
      | 'user_explicit_retry'
      | 'post_checkout_return'
      | 'billing_portal_return'
      | 'sensitive_gate_check'
      | 'auth_401_recovery'
      | 'mutation_reconcile'
  }
}

export type GetPreferredNameResponse =
  | {
      ok: true
      preferredName: string
    }
  | {
      ok: false
      errorCode: AccountSyncErrorCode
      error?: string
    }

/** 更新账号称呼（空白=清空）；成功写回本机缓存。 */
export type UpdatePreferredNameMessage = {
  scope: BackgroundMessageScope
  type: 'UPDATE_PREFERRED_NAME'
  payload: {
    preferredName: string
  }
}

export type UpdatePreferredNameResponse =
  | {
      ok: true
      preferredName: string
    }
  | {
      ok: false
      errorCode: AccountSyncErrorCode
      error?: string
    }

/** 创建 Dodo Customer Portal 短时链接（正式 Pro）。 */
export type CreateBillingPortalSessionMessage = {
  scope: BackgroundMessageScope
  type: 'CREATE_BILLING_PORTAL_SESSION'
}

export type CreateBillingPortalSessionResponse =
  | {
      ok: true
      portalUrl: string
    }
  | {
      ok: false
      errorCode: AccountSyncErrorCode
      error?: string
    }

export type AccountSyncBackgroundMessage =
  | AuthSignInMessage
  | AuthSignOutMessage
  | GetAuthStateMessage
  | EnsureTrialTokenBackgroundMessage
  | RefreshAuthProfileMessage
  | GetSyncStatusMessage
  | GetLoginMigrationStatusMessage
  | ResolveLoginMigrationMessage
  | SetSyncEnabledMessage
  | SetMcpReadOnlyMessage
  | RunIncrementalMemorySyncMessage
  | AckPrivacyNoticeMessage
  | DeleteCloudMemoryMessage
  | DeleteAccountMessage
  | ExportLocalMemoryMessage
  | ClearLocalMemoryMessage
  | ClearLocalRecallAdaptationMessage
  | GetSubscriptionStatusMessage
  | ListAccountDevicesMessage
  | RenameAccountDeviceMessage
  | RevokeAccountDeviceMessage
  | GetPreferredNameMessage
  | UpdatePreferredNameMessage
  | CreateBillingPortalSessionMessage

export type AccountSyncBackgroundResponse =
  | AuthSignInResponse
  | AuthSignOutResponse
  | GetAuthStateResponse
  | EnsureTrialTokenBackgroundResponse
  | RefreshAuthProfileResponse
  | GetSyncStatusResponse
  | GetLoginMigrationStatusResponse
  | ResolveLoginMigrationResponse
  | SetSyncEnabledResponse
  | SetMcpReadOnlyResponse
  | RunIncrementalMemorySyncResponse
  | SyncReplaceWithLocalResponse
  | SyncReplaceWithRemoteResponse
  | AckPrivacyNoticeResponse
  | DeleteCloudMemoryResponse
  | DeleteAccountResponse
  | ExportLocalMemoryResponse
  | ClearLocalMemoryResponse
  | ClearLocalRecallAdaptationResponse
  | GetSubscriptionStatusResponse
  | ListAccountDevicesResponse
  | RenameAccountDeviceResponse
  | RevokeAccountDeviceResponse
  | GetPreferredNameResponse
  | UpdatePreferredNameResponse
  | CreateBillingPortalSessionResponse

const ForceFreshReasonSchema = z.enum(FORCE_FRESH_REASONS)

/** GET_SYNC_STATUS 可选 payload */
export const GetSyncStatusPayloadSchema = z
  .object({
    includeRemote: z.boolean().optional()
  })
  .optional()

export function parseGetSyncStatusPayload(
  value: unknown
): z.infer<typeof GetSyncStatusPayloadSchema> {
  return GetSyncStatusPayloadSchema.parse(value)
}

/** RESOLVE_LOGIN_MIGRATION payload */
export const ResolveLoginMigrationPayloadSchema = z.object({
  action: LoginMigrationActionSchema
})

export function parseResolveLoginMigrationPayload(
  value: unknown
): z.infer<typeof ResolveLoginMigrationPayloadSchema> {
  return ResolveLoginMigrationPayloadSchema.parse(value)
}

/** SET_SYNC_ENABLED payload */
export const SetSyncEnabledPayloadSchema = z.object({
  enabled: z.boolean()
})

export function parseSetSyncEnabledPayload(
  value: unknown
): z.infer<typeof SetSyncEnabledPayloadSchema> {
  return SetSyncEnabledPayloadSchema.parse(value)
}

/** SET_MCP_READ_ONLY payload */
export const SetMcpReadOnlyPayloadSchema = z.object({
  enabled: z.boolean()
})

export function parseSetMcpReadOnlyPayload(
  value: unknown
): z.infer<typeof SetMcpReadOnlyPayloadSchema> {
  return SetMcpReadOnlyPayloadSchema.parse(value)
}

/** RUN_INCREMENTAL_MEMORY_SYNC 可选 payload */
export const RunIncrementalMemorySyncPayloadSchema = z
  .object({
    flushMediaUploadForSignOut: z.boolean().optional(),
    userInitiated: z.boolean().optional()
  })
  .optional()

export function parseRunIncrementalMemorySyncPayload(
  value: unknown
): z.infer<typeof RunIncrementalMemorySyncPayloadSchema> {
  return RunIncrementalMemorySyncPayloadSchema.parse(value)
}

/** GET_SUBSCRIPTION_STATUS 可选 payload */
export const GetSubscriptionStatusPayloadSchema = z
  .object({
    refresh: z.boolean().optional(),
    forceReason: ForceFreshReasonSchema.optional(),
    reconcile: z.boolean().optional()
  })
  .optional()

export function parseGetSubscriptionStatusPayload(
  value: unknown
): z.infer<typeof GetSubscriptionStatusPayloadSchema> {
  return GetSubscriptionStatusPayloadSchema.parse(value)
}

/** RENAME_ACCOUNT_DEVICE payload */
export const RenameAccountDevicePayloadSchema = z.object({
  deviceId: z.string().min(1),
  name: z.string().min(1)
})

export function parseRenameAccountDevicePayload(
  value: unknown
): z.infer<typeof RenameAccountDevicePayloadSchema> {
  return RenameAccountDevicePayloadSchema.parse(value)
}

/** REVOKE_ACCOUNT_DEVICE payload */
export const RevokeAccountDevicePayloadSchema = z.object({
  deviceId: z.string().min(1)
})

export function parseRevokeAccountDevicePayload(
  value: unknown
): z.infer<typeof RevokeAccountDevicePayloadSchema> {
  return RevokeAccountDevicePayloadSchema.parse(value)
}

/** GET_PREFERRED_NAME 可选 payload */
export const GetPreferredNamePayloadSchema = z
  .object({
    refresh: z.boolean().optional(),
    forceReason: ForceFreshReasonSchema.optional()
  })
  .optional()

export function parseGetPreferredNamePayload(
  value: unknown
): z.infer<typeof GetPreferredNamePayloadSchema> {
  return GetPreferredNamePayloadSchema.parse(value)
}

/** UPDATE_PREFERRED_NAME payload */
export const UpdatePreferredNamePayloadSchema = z.object({
  preferredName: z.string()
})

export function parseUpdatePreferredNamePayload(
  value: unknown
): z.infer<typeof UpdatePreferredNamePayloadSchema> {
  return UpdatePreferredNamePayloadSchema.parse(value)
}
