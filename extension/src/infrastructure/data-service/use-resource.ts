/**
 * 页面侧资源消费面：首帧只读 storage 信封，后台经 SW 协调核刷新。
 * 隐藏 / inactive 默认不触发刷新；删除事件不 fetch；换号清内存残留。
 * 不引入 Vue Query / Pinia。
 */

import { computed, onMounted, onUnmounted, ref, unref, watch, type Ref } from 'vue'

import type { CacheEnvelope } from '@/core/data-service/cache-envelope'
import type { ForceFreshReason } from '@/core/data-service/force-fresh-reason'
import {
  getDataResourceCatalogEntry,
  type DataResourceKey,
  type ResourceScope
} from '@/core/data-service/resource-catalog'
import { ACCOUNT_BINDING_STORAGE_KEY } from '@/core/identity/local-profile'
import { DEVICE_SESSION_STORAGE_KEY } from '@/core/identity/device-session'
import { TRIAL_TOKEN_SESSION_STORAGE_KEY } from '@/core/identity/trial-token-session'
import {
  interpretPageSnapshotEnvelope,
  resolvePageScopeKeyFromLocal,
  type PageSnapshotReadResult
} from '@/infrastructure/data-service/page-snapshot-reader'
import { getDataServiceApiEnv } from '@/infrastructure/data-service/api-env'
import {
  fetchAiHostedQuota,
  fetchSubscriptionStatus
} from '@/infrastructure/messaging/background-client'
import { logger } from '@/infrastructure/logging/logger'

export type ResourceFreshness = 'fresh' | 'stale_ok' | 'unknown'

export type UseResourceOptions = {
  /**
   * 是否活跃可见；false 时不触发后台刷新（隐藏 section / 不可见页）。
   * 默认 true。
   */
  active?: Ref<boolean> | boolean
  /** 可注入 now（单测） */
  nowMs?: () => number
}

export type UseResourceRefreshOptions = {
  force?: boolean
  /** force 时透传闭集原因；缺省 user_explicit_retry */
  forceReason?: ForceFreshReason
}

export type UseResourceResult<T> = {
  /** 信封载荷；unknown 时为 null（不猜） */
  data: Ref<T | null>
  /** 完整信封（含 fetchedAt）；unknown 时 null */
  envelope: Ref<CacheEnvelope<T> | null>
  freshness: Ref<ResourceFreshness>
  /** 首帧本地读是否已结束 */
  hydrated: Ref<boolean>
  /** 正在经 SW 刷新 */
  refreshing: Ref<boolean>
  /** 显式刷新（走 coordinator；force 用 user_explicit_retry 或传入 forceReason） */
  refresh: (options?: UseResourceRefreshOptions) => Promise<void>
}

function applyInterpretResult<T>(
  interpreted: PageSnapshotReadResult<T>,
  data: Ref<T | null>,
  envelope: Ref<CacheEnvelope<T> | null>,
  freshness: Ref<ResourceFreshness>
): { shouldBackgroundRefresh: boolean } {
  if (interpreted.status === 'unknown') {
    data.value = null
    envelope.value = null
    freshness.value = 'unknown'
    return { shouldBackgroundRefresh: interpreted.reason === 'expired' }
  }
  data.value = interpreted.envelope.data
  envelope.value = interpreted.envelope
  freshness.value = interpreted.status
  return { shouldBackgroundRefresh: interpreted.shouldBackgroundRefresh }
}

function clearLocalSnapshot<T>(
  data: Ref<T | null>,
  envelope: Ref<CacheEnvelope<T> | null>,
  freshness: Ref<ResourceFreshness>
): void {
  data.value = null
  envelope.value = null
  freshness.value = 'unknown'
}

/** 安装级试用令牌是否存在（只读；trial 配额可在 signed_out 刷新）。 */
async function hasTrialTokenSession(): Promise<boolean> {
  try {
    const bag = await chrome.storage.local.get(TRIAL_TOKEN_SESSION_STORAGE_KEY)
    const raw = bag[TRIAL_TOKEN_SESSION_STORAGE_KEY]
    if (typeof raw !== 'object' || raw === null) {
      return false
    }
    const token = (raw as { trialToken?: unknown }).trialToken
    return typeof token === 'string' && token.trim().length > 0
  } catch {
    return false
  }
}

/**
 * 未登录账号级资源默认不盲发 IPC；ai.hosted_quota + trial token 例外。
 */
async function mayBackgroundRefresh(
  resourceKey: DataResourceKey,
  scopeKey: string,
  entryScope: ResourceScope
): Promise<boolean> {
  if (scopeKey !== 'signed_out' || entryScope !== 'account') {
    return true
  }
  if (resourceKey === 'ai.hosted_quota') {
    return hasTrialTokenSession()
  }
  return false
}

/**
 * 经既有消息打到 SW 协调核（本批不新增 message type）。
 * account.context / subscription / preferred_name → GET_SUBSCRIPTION_STATUS（合并包）
 * ai.hosted_quota → GET_AI_HOSTED_QUOTA（force / forceReason 真透传）
 */
async function refreshViaCoordinator(
  resourceKey: DataResourceKey,
  options: UseResourceRefreshOptions
): Promise<void> {
  const force = options.force === true
  const forceReason = options.forceReason ?? (force ? 'user_explicit_retry' : undefined)
  if (resourceKey === 'ai.hosted_quota') {
    await fetchAiHostedQuota(
      force
        ? {
            refresh: true,
            ...(forceReason ? { forceReason } : {})
          }
        : undefined
    )
    return
  }
  if (
    resourceKey === 'account.context' ||
    resourceKey === 'account.subscription' ||
    resourceKey === 'account.preferred_name'
  ) {
    await fetchSubscriptionStatus(
      force
        ? {
            refresh: true,
            ...(forceReason ? { forceReason } : {})
          }
        : undefined
    )
    return
  }
  throw new Error(`use_resource_refresh_unsupported:${resourceKey}`)
}

/**
 * 组合式：输入 resourceKey，输出快照 / 新鲜度 / refresh。
 */
export function useResource<T = unknown>(
  resourceKey: DataResourceKey,
  options?: UseResourceOptions
): UseResourceResult<T> {
  const data = ref<T | null>(null) as Ref<T | null>
  const envelope = ref<CacheEnvelope<T> | null>(null) as Ref<CacheEnvelope<T> | null>
  const freshness = ref<ResourceFreshness>('unknown')
  const hydrated = ref(false)
  const refreshing = ref(false)

  const entry = getDataResourceCatalogEntry(resourceKey)
  const storageKey = entry?.storageKey ?? null

  /** 当前页面侧已知 scope；换号时与 storage 比对并清残留 */
  let knownScopeKey = 'signed_out'
  /** storage 变更单调序号：防写后删乱序复活 */
  let storageChangeSeq = 0
  let unmounted = false

  const isActive = computed(() => {
    if (options?.active === undefined) {
      return true
    }
    return Boolean(unref(options.active))
  })

  function wallNowMs(): number {
    return options?.nowMs ? options.nowMs() : Date.now()
  }

  async function hydrateFromLocal(triggerBackground: boolean): Promise<void> {
    if (!entry || !storageKey) {
      freshness.value = 'unknown'
      hydrated.value = true
      return
    }
    const seq = storageChangeSeq
    try {
      const scopeKey = await resolvePageScopeKeyFromLocal()
      if (unmounted || seq !== storageChangeSeq) {
        return
      }
      knownScopeKey = scopeKey
      const bag = await chrome.storage.local.get(storageKey)
      if (unmounted || seq !== storageChangeSeq) {
        return
      }
      const interpreted = interpretPageSnapshotEnvelope<T>({
        resourceKey,
        scopeKey,
        raw: bag[storageKey],
        apiEnv: getDataServiceApiEnv(),
        nowMs: wallNowMs()
      })
      if (unmounted || seq !== storageChangeSeq) {
        return
      }
      const { shouldBackgroundRefresh } = applyInterpretResult(
        interpreted,
        data,
        envelope,
        freshness
      )
      hydrated.value = true
      if (
        triggerBackground &&
        isActive.value &&
        (shouldBackgroundRefresh || interpreted.status === 'unknown')
      ) {
        if (!(await mayBackgroundRefresh(resourceKey, scopeKey, entry.scope))) {
          return
        }
        if (unmounted || seq !== storageChangeSeq) {
          return
        }
        void refresh({ force: false })
      }
    } catch (error) {
      logger.warn('DataService', 'useResource 本地 hydration 失败', {
        resourceKey,
        error: error instanceof Error ? error.message : String(error)
      })
      if (!unmounted && seq === storageChangeSeq) {
        freshness.value = 'unknown'
        hydrated.value = true
      }
    }
  }

  async function refresh(input?: UseResourceRefreshOptions): Promise<void> {
    if (!isActive.value && !input?.force) {
      return
    }
    if (refreshing.value) {
      return
    }
    refreshing.value = true
    /** 本轮刷新内代际失效有界重试计数（至多 1；防连跳风暴） */
    let generationInvalidatedRetries = 0
    try {
      // 代际失效：仍登录且未卸载时有界重试 1 次；signed_out 不盲发
      // eslint-disable-next-line no-constant-condition -- 有界重试循环（至多 2 次尝试）
      while (true) {
        try {
          await refreshViaCoordinator(resourceKey, input ?? {})
          if (unmounted) {
            return
          }
          // SW 写信封后 storage.onChanged 会再 hydrate；此处再读一次保证同帧
          await hydrateFromLocal(false)
          return
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          const isInvalidated = message === 'session_generation_invalidated'
          if (!isInvalidated || unmounted || generationInvalidatedRetries >= 1) {
            logger.warn('DataService', 'useResource 刷新失败（保留旧快照）', {
              resourceKey,
              error: message
            })
            return
          }
          const scopeKey = await resolvePageScopeKeyFromLocal()
          if (unmounted || scopeKey === 'signed_out') {
            logger.warn('DataService', 'useResource 代际失效后已退登，跳过重试', {
              resourceKey,
              scopeKey
            })
            return
          }
          if (!entry || !(await mayBackgroundRefresh(resourceKey, scopeKey, entry.scope))) {
            return
          }
          generationInvalidatedRetries += 1
          knownScopeKey = scopeKey
          logger.info('DataService', 'useResource 代际失效有界重试', {
            resourceKey,
            attempt: generationInvalidatedRetries
          })
        }
      }
    } finally {
      if (!unmounted) {
        refreshing.value = false
      }
    }
  }

  function onStorageChanged(
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string
  ): void {
    if (areaName !== 'local') {
      return
    }

    // 换号 / 退登：scope 变化立即清不匹配的内存快照
    if (DEVICE_SESSION_STORAGE_KEY in changes || ACCOUNT_BINDING_STORAGE_KEY in changes) {
      const seq = ++storageChangeSeq
      void (async () => {
        const nextScope = await resolvePageScopeKeyFromLocal()
        if (unmounted || seq !== storageChangeSeq) {
          return
        }
        if (nextScope !== knownScopeKey) {
          knownScopeKey = nextScope
          clearLocalSnapshot(data, envelope, freshness)
          // 新 scope 下重读本机信封（不因换号盲发；由 hydrate 门禁决定）
          await hydrateFromLocal(isActive.value)
        }
      })()
    }

    if (!storageKey || !(storageKey in changes)) {
      return
    }
    const change = changes[storageKey]
    const seq = ++storageChangeSeq
    // 删除事件：清本地展示，不触发拉取
    if (!change || change.newValue === undefined) {
      if (!unmounted) {
        clearLocalSnapshot(data, envelope, freshness)
      }
      return
    }
    void (async () => {
      const scopeKey = await resolvePageScopeKeyFromLocal()
      if (unmounted || seq !== storageChangeSeq) {
        return
      }
      knownScopeKey = scopeKey
      const interpreted = interpretPageSnapshotEnvelope<T>({
        resourceKey,
        scopeKey,
        raw: change.newValue,
        apiEnv: getDataServiceApiEnv(),
        nowMs: wallNowMs()
      })
      if (unmounted || seq !== storageChangeSeq) {
        return
      }
      applyInterpretResult(interpreted, data, envelope, freshness)
    })()
  }

  onMounted(() => {
    unmounted = false
    void hydrateFromLocal(true)
    chrome.storage.onChanged.addListener(onStorageChanged)
  })

  onUnmounted(() => {
    unmounted = true
    chrome.storage.onChanged.removeListener(onStorageChanged)
  })

  // 切可见：按墙钟重算新鲜度；隐藏期间过期才刷；未过期零请求；未登录门禁复用
  watch(isActive, active => {
    if (!active || !hydrated.value) {
      return
    }
    const seq = storageChangeSeq
    void (async () => {
      if (!entry || !storageKey) {
        return
      }
      const scopeKey = await resolvePageScopeKeyFromLocal()
      if (unmounted || seq !== storageChangeSeq) {
        return
      }
      knownScopeKey = scopeKey
      const bag = await chrome.storage.local.get(storageKey)
      if (unmounted || seq !== storageChangeSeq) {
        return
      }
      const interpreted = interpretPageSnapshotEnvelope<T>({
        resourceKey,
        scopeKey,
        raw: bag[storageKey],
        apiEnv: getDataServiceApiEnv(),
        nowMs: wallNowMs()
      })
      if (unmounted || seq !== storageChangeSeq) {
        return
      }
      const { shouldBackgroundRefresh } = applyInterpretResult(
        interpreted,
        data,
        envelope,
        freshness
      )
      if (!(shouldBackgroundRefresh || interpreted.status === 'unknown')) {
        return
      }
      if (!(await mayBackgroundRefresh(resourceKey, scopeKey, entry.scope))) {
        return
      }
      if (unmounted || seq !== storageChangeSeq || !isActive.value) {
        return
      }
      void refresh({ force: false })
    })()
  })

  return {
    data,
    envelope,
    freshness,
    hydrated,
    refreshing,
    refresh
  }
}
