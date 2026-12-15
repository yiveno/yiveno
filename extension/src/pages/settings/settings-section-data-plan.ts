/**
 * Settings 当前分区 → 本轮应加载的数据面（Batch 2 编排纯函数）。
 * 供 use-settings-page 与请求预算单测共用。
 */

import type { SettingsSectionId } from '@/core/settings/settings-sections'
import {
  sectionNeedsAccountDevices,
  sectionNeedsAuthContext,
  sectionNeedsChromeBookmarkImport,
  sectionNeedsCommands,
  sectionNeedsHostedQuota,
  sectionNeedsMemoryMediaUsage,
  sectionNeedsPrivacyLearning,
  sectionNeedsSubscriptionRefresh,
  sectionNeedsSyncLocalCounts,
  sectionNeedsVaultInventory,
  shouldFetchSyncRemoteStatus
} from '@/pages/settings/settings-section-load-gate'

export type SettingsSectionDataPlan = {
  /** 拉 GET_AUTH_STATE 并 settle 账号壳 */
  authContext: boolean
  /** 本机 sync 计数（零网络 IPC） */
  syncLocalCounts: boolean
  /** 是否附带远端 sync status */
  syncRemoteStatus: boolean
  /** 订阅快照（经协调核；热快照可零网络） */
  subscription: boolean
  /** 金库本机库存 */
  vaultInventory: boolean
  /** 托管配额 */
  hostedQuota: boolean
  /** 设备列表 */
  accountDevices: boolean
  /** 快捷键 */
  commands: boolean
  /** 书签灌库 */
  chromeBookmarkImport: boolean
  /** 隐私学习双状态 */
  privacyLearning: boolean
  /** 媒体用量 */
  memoryMediaUsage: boolean
}

/**
 * 按当前分区 + 远端 TTL 算出本轮数据面。
 * `forceAuthContext`：外跳返回 / 会话变更时强制鉴权 settle。
 */
export function planSettingsSectionDataLoad(input: {
  section: SettingsSectionId
  remoteFetchedAtMs: number | null | undefined
  forceAuthContext?: boolean
  forceSyncRemote?: boolean
  nowMs?: number
}): SettingsSectionDataPlan {
  const section = input.section
  const authContext = input.forceAuthContext === true || sectionNeedsAuthContext(section)
  return {
    authContext,
    syncLocalCounts: sectionNeedsSyncLocalCounts(section),
    syncRemoteStatus: shouldFetchSyncRemoteStatus({
      section,
      remoteFetchedAtMs: input.remoteFetchedAtMs,
      force: input.forceSyncRemote === true,
      ...(input.nowMs !== undefined ? { nowMs: input.nowMs } : {})
    }),
    subscription: sectionNeedsSubscriptionRefresh(section),
    vaultInventory: sectionNeedsVaultInventory(section),
    hostedQuota: sectionNeedsHostedQuota(section),
    accountDevices: sectionNeedsAccountDevices(section),
    commands: sectionNeedsCommands(section),
    chromeBookmarkImport: sectionNeedsChromeBookmarkImport(section),
    privacyLearning: sectionNeedsPrivacyLearning(section),
    memoryMediaUsage: sectionNeedsMemoryMediaUsage(section)
  }
}

/**
 * 统计计划中「可能打网络」的远端面数量（预算断言用）。
 * 不含本机零网络面；subscription / auth 热快照由协调核再压到 0。
 */
export function countPlannedRemoteFaces(plan: SettingsSectionDataPlan): number {
  let n = 0
  if (plan.authContext) n += 1
  if (plan.syncRemoteStatus) n += 1
  if (plan.subscription) n += 1
  if (plan.hostedQuota) n += 1
  if (plan.accountDevices) n += 1
  return n
}
