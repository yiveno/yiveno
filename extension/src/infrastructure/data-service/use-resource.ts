/**
 * 页面侧资源消费面：首帧只读 storage 信封，后台经 SW 协调核刷新。
 * 隐藏 / inactive 默认不触发刷新；不引入 Vue Query / Pinia。
 */

import { computed, onMounted, onUnmounted, ref, unref, watch, type Ref } from 'vue'

import type { CacheEnvelope } from '@/core/data-service/cache-envelope'
import {
  getDataResourceCatalogEntry,
  type DataResourceKey
} from '@/core/data-service/resource-catalog'
import {
  interpretPageSnapshotEnvelope,
  type PageSnapshotReadResult
} from '@/infrastructure/data-service/page-snapshot-reader'
import { getDataServiceApiEnv } from '@/infrastructure/data-service/api-env'
import {
  fetchAiHostedQuota,
  fetchSubscriptionStatus
} from '@/infrastructure/messaging/background-client'
import { DEVICE_SESSION_STORAGE_KEY } from '@/core/identity/device-session'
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
  /** 显式刷新（走 coordinator；force 用 user_explicit_retry） */
  refresh: (options?: { force?: boolean }) => Promise<void>
}

async function resolvePageScopeKey(): Promise<string> {
  try {
    const bag = await chrome.storage.local.get(DEVICE_SESSION_STORAGE_KEY)
    const session = bag[DEVICE_SESSION_STORAGE_KEY] as { userId?: string } | undefined
    const userId = typeof session?.userId === 'string' ? session.userId.trim() : ''
    return userId || 'signed_out'
  } catch {
    return 'signed_out'
  }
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

/**
 * 经既有消息打到 SW 协调核（本批不新增 message type）。
 * account.context / subscription / preferred_name → GET_SUBSCRIPTION_STATUS（合并包）
 * ai.hosted_quota → GET_AI_HOSTED_QUOTA
 */
async function refreshViaCoordinator(resourceKey: DataResourceKey, force: boolean): Promise<void> {
  if (resourceKey === 'ai.hosted_quota') {
    await fetchAiHostedQuota()
    return
  }
  if (
    resourceKey === 'account.context' ||
    resourceKey === 'account.subscription' ||
    resourceKey === 'account.preferred_name'
  ) {
    await fetchSubscriptionStatus(force ? { refresh: true } : undefined)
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

  const isActive = computed(() => {
    if (options?.active === undefined) {
      return true
    }
    return Boolean(unref(options.active))
  })

  async function hydrateFromLocal(triggerBackground: boolean): Promise<void> {
    if (!entry || !storageKey) {
      freshness.value = 'unknown'
      hydrated.value = true
      return
    }
    try {
      const scopeKey = await resolvePageScopeKey()
      const bag = await chrome.storage.local.get(storageKey)
      const interpreted = interpretPageSnapshotEnvelope<T>({
        resourceKey,
        scopeKey,
        raw: bag[storageKey],
        apiEnv: getDataServiceApiEnv(),
        ...(options?.nowMs ? { nowMs: options.nowMs() } : {})
      })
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
        // 未登录且资源为账号级：不主动拉（header / Settings 既有门禁）
        if (scopeKey === 'signed_out' && entry.scope === 'account') {
          return
        }
        void refresh({ force: false })
      }
    } catch (error) {
      logger.warn('DataService', 'useResource 本地 hydration 失败', {
        resourceKey,
        error: error instanceof Error ? error.message : String(error)
      })
      freshness.value = 'unknown'
      hydrated.value = true
    }
  }

  async function refresh(input?: { force?: boolean }): Promise<void> {
    if (!isActive.value && !input?.force) {
      return
    }
    if (refreshing.value) {
      return
    }
    refreshing.value = true
    try {
      await refreshViaCoordinator(resourceKey, input?.force === true)
      // SW 写信封后 storage.onChanged 会再 hydrate；此处再读一次保证同帧
      await hydrateFromLocal(false)
    } catch (error) {
      logger.warn('DataService', 'useResource 刷新失败（保留旧快照）', {
        resourceKey,
        error: error instanceof Error ? error.message : String(error)
      })
    } finally {
      refreshing.value = false
    }
  }

  function onStorageChanged(
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string
  ): void {
    if (areaName !== 'local' || !storageKey || !(storageKey in changes)) {
      return
    }
    const change = changes[storageKey]
    // 删除事件：清本地展示，不触发拉取
    if (!change || change.newValue === undefined) {
      data.value = null
      envelope.value = null
      freshness.value = 'unknown'
      return
    }
    void (async () => {
      const scopeKey = await resolvePageScopeKey()
      // 只响应本账号信封：scope 不匹配按 miss
      const interpreted = interpretPageSnapshotEnvelope<T>({
        resourceKey,
        scopeKey,
        raw: change.newValue,
        apiEnv: getDataServiceApiEnv(),
        ...(options?.nowMs ? { nowMs: options.nowMs() } : {})
      })
      applyInterpretResult(interpreted, data, envelope, freshness)
    })()
  }

  onMounted(() => {
    void hydrateFromLocal(true)
    chrome.storage.onChanged.addListener(onStorageChanged)
  })

  onUnmounted(() => {
    chrome.storage.onChanged.removeListener(onStorageChanged)
  })

  watch(isActive, active => {
    if (active && hydrated.value && freshness.value !== 'fresh') {
      void refresh({ force: false })
    }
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
