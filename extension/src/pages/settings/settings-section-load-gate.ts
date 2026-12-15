/**
 * Settings 分区加载门控（Batch 2）。
 * 隐藏 section 不启远端读 / 不订阅刷新；本机零网络资源可按需读。
 */

import type { SettingsSectionId } from '@/core/settings/settings-sections'

/** sync.remote_status 新鲜窗：2 分钟。 */
export const SYNC_REMOTE_STATUS_FRESH_MS = 2 * 60 * 1000

/** sync.remote_status 展示最大陈旧窗：15 分钟。 */
export const SYNC_REMOTE_STATUS_MAX_STALE_MS = 15 * 60 * 1000

/**
 * 当前分区是否需要展示同步本机计数（零网络 IPC）。
 * account / plan_usage / sync 共用本机事实行。
 */
export function sectionNeedsSyncLocalCounts(section: SettingsSectionId): boolean {
  return section === 'account' || section === 'plan_usage' || section === 'sync'
}

/**
 * 当前分区是否允许读 sync.remote_status（仍受 TTL 门控）。
 */
export function sectionNeedsSyncRemoteStatus(section: SettingsSectionId): boolean {
  return section === 'account' || section === 'plan_usage' || section === 'sync'
}

/** account.devices 仅账户区可见时读。 */
export function sectionNeedsAccountDevices(section: SettingsSectionId): boolean {
  return section === 'account'
}

/** 托管配额：AI / 使用情况。 */
export function sectionNeedsHostedQuota(section: SettingsSectionId): boolean {
  return section === 'ai' || section === 'plan_usage'
}

/** 金库本机库存：使用情况。 */
export function sectionNeedsVaultInventory(section: SettingsSectionId): boolean {
  return section === 'plan_usage'
}

/** 订阅快照网络刷新：账户 / 使用情况 / 同步（门禁与 Pro 提示）。 */
export function sectionNeedsSubscriptionRefresh(section: SettingsSectionId): boolean {
  return section === 'account' || section === 'plan_usage' || section === 'sync'
}

/**
 * 是否应走鉴权上下文 settle（GET_AUTH_STATE）。
 * 账户相关三栏 + 显式 force（外跳返回 / 会话变更）。
 */
export function sectionNeedsAuthContext(section: SettingsSectionId): boolean {
  return section === 'account' || section === 'plan_usage' || section === 'sync'
}

/** 快捷键绑定列表。 */
export function sectionNeedsCommands(section: SettingsSectionId): boolean {
  return section === 'shortcuts'
}

/** 书签灌库状态。 */
export function sectionNeedsChromeBookmarkImport(section: SettingsSectionId): boolean {
  return section === 'capture'
}

/** 双线程学习 + 浏览习惯导入。 */
export function sectionNeedsPrivacyLearning(section: SettingsSectionId): boolean {
  return section === 'privacy'
}

/** 媒体用量。 */
export function sectionNeedsMemoryMediaUsage(section: SettingsSectionId): boolean {
  return section === 'data_management'
}

/**
 * sync.remote_status 是否仍在新鲜窗内（热快照零网络）。
 * 缺时间戳 → 视为过期。
 */
export function isSyncRemoteStatusFresh(
  fetchedAtMs: number | null | undefined,
  nowMs = Date.now(),
  freshMs = SYNC_REMOTE_STATUS_FRESH_MS
): boolean {
  if (fetchedAtMs == null || !Number.isFinite(fetchedAtMs)) {
    return false
  }
  return nowMs - fetchedAtMs < freshMs
}

/**
 * sync.remote_status 是否仍可展示（未超 maxStale）。
 * 超窗 → 未知，不猜旧远端计数为权威。
 */
export function isSyncRemoteStatusWithinMaxStale(
  fetchedAtMs: number | null | undefined,
  nowMs = Date.now(),
  maxStaleMs = SYNC_REMOTE_STATUS_MAX_STALE_MS
): boolean {
  if (fetchedAtMs == null || !Number.isFinite(fetchedAtMs)) {
    return false
  }
  return nowMs - fetchedAtMs < maxStaleMs
}

/**
 * 可见分区切入时是否应拉远端 sync status。
 * 隐藏 / 未过期 → false。
 */
export function shouldFetchSyncRemoteStatus(input: {
  section: SettingsSectionId
  remoteFetchedAtMs: number | null | undefined
  force?: boolean
  nowMs?: number
}): boolean {
  if (input.force === true) {
    return sectionNeedsSyncRemoteStatus(input.section)
  }
  if (!sectionNeedsSyncRemoteStatus(input.section)) {
    return false
  }
  return !isSyncRemoteStatusFresh(input.remoteFetchedAtMs, input.nowMs)
}
