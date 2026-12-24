/**
 * 数据服务资源登记表（Batch 1A）。
 * 未登记资源不得新增远端请求；契约测试机械拦截 catalog 外 fetch / 消息。
 */

import { FORCE_FRESH_REASONS, type ForceFreshReason } from './force-fresh-reason'
import { STORAGE_KEYS, WORKER_ROUTES } from '@yiveno/types'

/** 资源作用域。 */
export type ResourceScope =
  | 'account' // 跟账号；退登必清
  | 'device' // 跟安装/设备
  | 'global' // 全局/非账号

/** 权威源。 */
export type ResourceAuthority =
  | 'worker' // Worker HTTP
  | 'local' // 仅本机
  | 'derived' // 由其它资源派生

/** 资源形态。 */
export type ResourceKind =
  | 'snapshot' // 快照型可读缓存
  | 'credential' // 凭证（不进本表被动读）
  | 'setting' // 本机设置

/** 成本档。 */
export type ResourceCostClass =
  | 'free_local' // 纯本机
  | 'cheap_get' // 幂等 GET 投影
  | 'reconcile' // 显式对账（可触 Dodo）

/** 隐私档。 */
export type ResourcePrivacyClass =
  | 'account_private' // 账号私有
  | 'device_private' // 设备私有
  | 'public' // 公开

/** 字段级 / 整包失败策略。 */
export type ResourceFailurePolicy =
  | 'keep_local_on_field_error' // 字段失败保留本机对应字段
  | 'whole_401_invalidates' // 身份 401 整包失效
  | 'network_uncertain_keep_session' // 网络不确定不清登录

/** 热路径请求预算（文档 + 契约对照）。 */
export type ResourceRequestBudget = {
  /** 热快照刷新（Vault / Side Panel / Settings） */
  hotSnapshotRefresh: 0
  /** 过期刷新（合并窗口内） */
  staleRefreshMax: 1
  /** 隐藏 section / 普通切标签且未过期 */
  hiddenOrTabSwitchFresh: 0
}

export type DataResourceKey =
  | 'account.context' // 账号上下文合并包
  | 'account.subscription' // 订阅投影
  | 'account.preferred_name' // 称呼
  | 'ai.hosted_quota' // 托管 LLM（+试用 embed）配额快照

export type DataResourceCatalogEntry = {
  /** 稳定资源键 */
  resourceKey: DataResourceKey
  /** 作用域 */
  scope: ResourceScope
  /** 权威 */
  authority: ResourceAuthority
  /** 形态 */
  kind: ResourceKind
  /** 新鲜窗（ms） */
  freshTtlMs: number
  /** 展示最大陈旧窗（ms）；敏感门禁不认此窗 */
  maxStaleMs: number
  /** 成本 */
  costClass: ResourceCostClass
  /** 隐私 */
  privacyClass: ResourcePrivacyClass
  /** 信封 schema 版本 */
  schemaVersion: number
  /** chrome.storage.local 键 */
  storageKey: string
  /** 失效事件（事件默认 markStale） */
  invalidateEvents: readonly string[]
  /** 退登是否清理 */
  clearOnSignOut: boolean
  /** 失败策略摘要 */
  failurePolicies: readonly ResourceFailurePolicy[]
  /** 请求预算 */
  requestBudget: ResourceRequestBudget
  /** Worker 路径（无则空） */
  workerPath: string | null
  /** 允许的 force reason（空=禁止 force） */
  allowedForceReasons: readonly ForceFreshReason[]
}

const THREE_MIN_MS = 3 * 60 * 1000
const FIVE_MIN_MS = 5 * 60 * 1000
const THIRTY_MIN_MS = 30 * 60 * 1000
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000

const DEFAULT_ACCOUNT_BUDGET: ResourceRequestBudget = {
  hotSnapshotRefresh: 0,
  staleRefreshMax: 1,
  hiddenOrTabSwitchFresh: 0
}

const ACCOUNT_FORCE_REASONS = FORCE_FRESH_REASONS

/**
 * 本批登记资源闭集。
 * 新增远端请求资源 → 必须先登记本表。
 */
export const DATA_RESOURCE_CATALOG: readonly DataResourceCatalogEntry[] = [
  {
    resourceKey: 'account.context',
    scope: 'account',
    authority: 'worker',
    kind: 'snapshot',
    freshTtlMs: FIVE_MIN_MS,
    maxStaleMs: SEVEN_DAYS_MS,
    costClass: 'cheap_get',
    privacyClass: 'account_private',
    schemaVersion: 1,
    storageKey: STORAGE_KEYS.DATA_ACCOUNT_CONTEXT,
    invalidateEvents: [
      'sign_out',
      'account_switch',
      'device_invalid',
      'post_checkout_return',
      'billing_portal_return',
      'mutation_reconcile'
    ],
    clearOnSignOut: true,
    failurePolicies: [
      'keep_local_on_field_error',
      'whole_401_invalidates',
      'network_uncertain_keep_session'
    ],
    requestBudget: DEFAULT_ACCOUNT_BUDGET,
    workerPath: WORKER_ROUTES.ACCOUNT_CONTEXT,
    allowedForceReasons: ACCOUNT_FORCE_REASONS
  },
  {
    resourceKey: 'account.subscription',
    scope: 'account',
    authority: 'derived',
    kind: 'snapshot',
    freshTtlMs: FIVE_MIN_MS,
    maxStaleMs: SEVEN_DAYS_MS,
    costClass: 'cheap_get',
    privacyClass: 'account_private',
    schemaVersion: 1,
    storageKey: STORAGE_KEYS.DATA_ACCOUNT_SUBSCRIPTION,
    invalidateEvents: ['sign_out', 'account_switch', 'device_invalid', 'subscription_changed'],
    clearOnSignOut: true,
    failurePolicies: ['keep_local_on_field_error', 'network_uncertain_keep_session'],
    requestBudget: DEFAULT_ACCOUNT_BUDGET,
    workerPath: null, // 随 account.context 合并拉取；禁止单独新增 fetch
    allowedForceReasons: ACCOUNT_FORCE_REASONS
  },
  {
    resourceKey: 'account.preferred_name',
    scope: 'account',
    authority: 'derived',
    kind: 'snapshot',
    freshTtlMs: FIVE_MIN_MS,
    maxStaleMs: SEVEN_DAYS_MS,
    costClass: 'cheap_get',
    privacyClass: 'account_private',
    schemaVersion: 1,
    storageKey: STORAGE_KEYS.DATA_ACCOUNT_PREFERRED_NAME,
    invalidateEvents: ['sign_out', 'account_switch', 'device_invalid', 'preferred_name_updated'],
    clearOnSignOut: true,
    failurePolicies: ['keep_local_on_field_error', 'network_uncertain_keep_session'],
    requestBudget: DEFAULT_ACCOUNT_BUDGET,
    workerPath: null,
    allowedForceReasons: ACCOUNT_FORCE_REASONS
  },
  {
    resourceKey: 'ai.hosted_quota',
    scope: 'account',
    authority: 'worker',
    kind: 'snapshot',
    freshTtlMs: THREE_MIN_MS,
    maxStaleMs: THIRTY_MIN_MS,
    costClass: 'cheap_get',
    privacyClass: 'account_private',
    schemaVersion: 1,
    storageKey: STORAGE_KEYS.DATA_AI_HOSTED_QUOTA,
    invalidateEvents: [
      'sign_out',
      'account_switch',
      'device_invalid',
      'ai_quota_action_backfill',
      'user_explicit_retry'
    ],
    clearOnSignOut: true,
    failurePolicies: [
      'keep_local_on_field_error',
      'whole_401_invalidates',
      'network_uncertain_keep_session'
    ],
    requestBudget: DEFAULT_ACCOUNT_BUDGET,
    workerPath: WORKER_ROUTES.AI_HOSTED_QUOTA,
    allowedForceReasons: ACCOUNT_FORCE_REASONS
  }
] as const

const CATALOG_BY_KEY = new Map(
  DATA_RESOURCE_CATALOG.map(entry => [entry.resourceKey, entry] as const)
)

/** 按 resourceKey 取登记项；未登记 → undefined。 */
export function getDataResourceCatalogEntry(
  resourceKey: string
): DataResourceCatalogEntry | undefined {
  return CATALOG_BY_KEY.get(resourceKey as DataResourceKey)
}

/** 是否已登记。 */
export function isRegisteredDataResource(resourceKey: string): boolean {
  return CATALOG_BY_KEY.has(resourceKey as DataResourceKey)
}

/** 全部已登记 storage 键（退登清理 / 契约四分集）。 */
function listDataResourceStorageKeys(): readonly string[] {
  return DATA_RESOURCE_CATALOG.map(entry => entry.storageKey)
}

/** 供契约测试与注册表对齐：导出只读列表。 */
export const DATA_RESOURCE_STORAGE_KEYS: readonly string[] = listDataResourceStorageKeys()

/** 带 Worker 路径的登记项（契约：仅这些可新增远端 GET）。 */
export function listCatalogWorkerPaths(): readonly string[] {
  return DATA_RESOURCE_CATALOG.map(entry => entry.workerPath).filter(
    (path): path is string => typeof path === 'string' && path.length > 0
  )
}
