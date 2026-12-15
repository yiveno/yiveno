/**
 * SW 单一资源协调核：single-flight + SWR 双继电器。
 * 同 epoch / 资源 / scope / 参数并发只允许一个在途；force 置 forceRequested 不被软窗短路；
 * epoch 变化作废旧 inflight 且不返还旧结果。
 */

import { classifyCacheEnvelope, type CacheEnvelope } from '@/core/data-service/cache-envelope'
import {
  getDataResourceCatalogEntry,
  isRegisteredDataResource,
  type DataResourceKey
} from '@/core/data-service/resource-catalog'
import { isForceFreshReason, type ForceFreshReason } from '@/core/data-service/force-fresh-reason'
import { getSessionEpoch, onSessionEpochBump } from '@/core/identity/session-epoch'
import { getDataServiceApiEnv } from '@/infrastructure/data-service/api-env'
import { logger } from '@/infrastructure/logging/logger'

export type CoordinatorFetchParams = {
  /** 可选查询参数指纹（如 reconcile） */
  reconcile?: boolean
}

export type CoordinatorGetOptions = {
  force?: boolean
  /** force 时必填且须在闭集内 */
  forceReason?: ForceFreshReason
  params?: CoordinatorFetchParams
  /** 有活跃可见订阅者时，事件失效才后台刷新；本批由调用方传入 */
  hasVisibleSubscriber?: boolean
}

export type CoordinatorGetResult<T> = {
  envelope: CacheEnvelope<T>
  /** 本次是否打了网络 */
  networked: boolean
  /** 是否后台刷新已安排（SWR） */
  backgroundRefreshScheduled: boolean
}

type InflightState<T> = {
  promise: Promise<CoordinatorGetResult<T>>
  forceRequested: boolean
  epoch: number
  paramKey: string
}

type Fetcher<T> = (input: {
  force: boolean
  forceReason: ForceFreshReason | null
  params: CoordinatorFetchParams
  epochAtStart: number
}) => Promise<CacheEnvelope<T>>

type Reader<T> = () => Promise<CacheEnvelope<T> | null>

function paramKeyOf(params?: CoordinatorFetchParams): string {
  return params?.reconcile ? 'reconcile=1' : 'reconcile=0'
}

/**
 * 每资源一个协调器实例（本批 account.context 用）。
 */
export class ResourceCoordinator<T> {
  private inflight: InflightState<T> | null = null
  private staleDiscardRecovering = false
  private readonly resourceKey: DataResourceKey
  private readonly readLocal: Reader<T>
  private readonly fetchRemote: Fetcher<T>
  private readonly scopeKeyResolver: () => Promise<string>

  constructor(input: {
    resourceKey: DataResourceKey
    readLocal: Reader<T>
    fetchRemote: Fetcher<T>
    scopeKeyResolver: () => Promise<string>
  }) {
    if (!isRegisteredDataResource(input.resourceKey)) {
      throw new Error(`unregistered_data_resource:${input.resourceKey}`)
    }
    this.resourceKey = input.resourceKey
    this.readLocal = input.readLocal
    this.fetchRemote = input.fetchRemote
    this.scopeKeyResolver = input.scopeKeyResolver
    onSessionEpochBump(() => {
      this.inflight = null
    })
  }

  /** 测试用：清空在途。 */
  resetInflightForTests(): void {
    this.inflight = null
    this.staleDiscardRecovering = false
  }

  async get(options?: CoordinatorGetOptions): Promise<CoordinatorGetResult<T>> {
    const entry = getDataResourceCatalogEntry(this.resourceKey)
    if (!entry) {
      throw new Error(`unregistered_data_resource:${this.resourceKey}`)
    }

    if (options?.force) {
      if (!options.forceReason || !isForceFreshReason(options.forceReason)) {
        throw new Error('invalid_force_fresh_reason')
      }
      if (!entry.allowedForceReasons.includes(options.forceReason)) {
        throw new Error('force_reason_not_allowed')
      }
    }

    const currentEpoch = getSessionEpoch()
    const pKey = paramKeyOf(options?.params)

    if (this.inflight) {
      if (this.inflight.epoch === currentEpoch && this.inflight.paramKey === pKey) {
        if (options?.force) {
          this.inflight.forceRequested = true
        }
        return this.inflight.promise
      }
      this.inflight = null
    }

    const state: InflightState<T> = {
      forceRequested: Boolean(options?.force),
      epoch: currentEpoch,
      paramKey: pKey,
      promise: null as unknown as Promise<CoordinatorGetResult<T>>
    }

    const run = (async (): Promise<CoordinatorGetResult<T>> => {
      if (!state.forceRequested) {
        const existing = await this.readLocal()
        const scopeKey = await this.scopeKeyResolver()
        // await 后复检：并发 force 可能已置位 → 不得软窗短路
        if (!state.forceRequested && existing && getSessionEpoch() === state.epoch) {
          const freshness = classifyCacheEnvelope(existing, {
            resourceKey: this.resourceKey,
            scopeKey,
            apiEnv: getDataServiceApiEnv(),
            schemaVersion: entry.schemaVersion
          })
          if (freshness === 'fresh' && !state.forceRequested) {
            return {
              envelope: existing,
              networked: false,
              backgroundRefreshScheduled: false
            }
          }
          if (freshness === 'stale_ok' && !state.forceRequested) {
            // SWR：先返回快照；inflight 清空后再后台刷新，避免 join 到本轮软结果
            const shouldBg = options?.hasVisibleSubscriber !== false
            if (shouldBg) {
              this.scheduleBackgroundRefresh(state.epoch, options?.params)
            }
            return {
              envelope: existing,
              networked: false,
              backgroundRefreshScheduled: shouldBg
            }
          }
        }
        if (getSessionEpoch() !== state.epoch) {
          throw new Error('session_generation_invalidated')
        }
      }

      const envelope = await this.fetchRemote({
        force: state.forceRequested,
        forceReason: options?.forceReason ?? null,
        params: options?.params ?? {},
        epochAtStart: state.epoch
      })
      if (getSessionEpoch() !== state.epoch) {
        throw new Error('session_generation_invalidated')
      }
      return {
        envelope,
        networked: true,
        backgroundRefreshScheduled: false
      }
    })().finally(() => {
      if (this.inflight === state) {
        this.inflight = null
      }
    })

    state.promise = run
    this.inflight = state
    return run
  }

  /**
   * 事件失效默认 markStale：有活跃可见订阅者才后台刷新。
   * 本批不单独持久 markStale 位——下次 get 见过期窗即刷新。
   */
  markStaleAndMaybeRefresh(input?: {
    hasVisibleSubscriber?: boolean
    params?: CoordinatorFetchParams
  }): void {
    if (input?.hasVisibleSubscriber === false) {
      logger.info('DataService', 'markStale 无可见订阅者，仅等下次读', {
        resourceKey: this.resourceKey
      })
      return
    }
    void this.get({
      force: true,
      forceReason: 'mutation_reconcile',
      ...(input?.params ? { params: input.params } : {}),
      hasVisibleSubscriber: true
    }).catch(error => {
      logger.warn('DataService', 'markStale 后台刷新失败', {
        resourceKey: this.resourceKey,
        error: error instanceof Error ? error.message : String(error)
      })
    })
  }

  private scheduleBackgroundRefresh(epochAtStart: number, params?: CoordinatorFetchParams): void {
    // 等当前 inflight finally 清空后再 force，避免并入软窗结果
    setTimeout(() => {
      void (async () => {
        if (this.staleDiscardRecovering) {
          return
        }
        if (getSessionEpoch() !== epochAtStart) {
          return
        }
        this.staleDiscardRecovering = true
        try {
          await this.get({
            force: true,
            forceReason: 'mutation_reconcile',
            ...(params ? { params } : {}),
            hasVisibleSubscriber: true
          })
        } catch (error) {
          logger.warn('DataService', 'SWR 后台刷新失败', {
            resourceKey: this.resourceKey,
            error: error instanceof Error ? error.message : String(error)
          })
        } finally {
          this.staleDiscardRecovering = false
        }
      })()
    }, 0)
  }
}
