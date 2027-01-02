/**
 * 金库批量删除碎纸编排：
 * - 单条或未注入 deleteBatch：沿用逐条 deleteOne；
 * - 多条且注入 deleteBatch：屏内可见行先批量落库并立刻播碎纸仪式，屏外条目按 150–200 分块批量软删；
 * - 屏外 = 虚拟列表未挂 DOM 或位于滚动视口外 → 计数并在仪式结束后统一本地移除；
 * - 仪式进行中严禁提前 removeLocally（避免列表提前上移塌陷、破坏在播槽位与 portal 对齐）。
 */

import {
  playListRowShred,
  type ListShredRowSpec,
  type ListShredRuntime
} from '@/ui/delete-shredder-list-play'
import { listBatchTotalMs, LIST_ROW_STAGGER_MS } from '@/ui/delete-shredder-ritual-physics'
import { interfaceAnimationEnabled } from '@/ui/interface-animation'

/** 默认单次批量删除分块条数（与后端 100–200 chunk 策略对齐）。 */
export const VAULT_DELETE_BATCH_DEFAULT_CHUNK_SIZE = 200

export type VaultDeleteShredItem = {
  id: string
  spec: ListShredRowSpec
}

export type VaultDeleteBatchOutcome = {
  deletedIds: readonly string[]
  notFoundIds: readonly string[]
  failedIds: readonly string[]
}

export type VaultDeleteShredHooks = {
  /** 调单条删除 API；返回 ok / not_found / fail */
  deleteOne: (id: string) => Promise<'ok' | 'not_found' | 'fail'>
  /** 可选：调批量删除 API（items.length > 1 时启用，分块 100–200 条） */
  deleteBatch?: (ids: readonly string[], totalCountHint: number) => Promise<VaultDeleteBatchOutcome>
  /** 可选：批量删除分块大小（默认 200） */
  batchChunkSize?: number
  /** 查找行槽与卡片面；无则视为屏外（虚拟窗外） */
  findRowEls: (id: string) => { slotEl: HTMLElement; cardEl: HTMLElement } | null
  /** 列表滚动根（用于准确判定 overscan 屏外行及跟随滚动） */
  getScrollRoot: () => HTMLElement | null
  /** 成功删除后从本地列表移除单条（有仪式则等整批仪式结束/跳过统一移除，零跳变） */
  removeLocally: (id: string) => void
  /** 可选：批量从本地列表移除多条（避免大批量删除时 O(N*M) 逐条重建数组） */
  removeLocallyBatch?: (ids: readonly string[]) => void
  /** 失败行原地标红 */
  markFailed: (id: string) => void
  /**
   * 真实完成进度：done = 已完成数（成功+失败），total = 选中总数，failCount = 累计失败。
   * 仅在删除请求结算后触发；禁定时器假推进。
   */
  onProgress?: (done: number, total: number, failCount: number) => void
}

export type VaultDeleteShredResult = {
  successCount: number
  failCount: number
  failedIds: string[]
  /** 用户中止（AbortSignal）；已处理块收尾后停止，剩余 id 在 remainingIds。 */
  aborted: boolean
  /** 尚未请求删除的 id（不含成功/失败）。 */
  remainingIds: string[]
}

/** 判定行槽是否位于滚动容器可视区内；无布局环境（scrollRoot 空或高为 0）兜底为屏内。 */
function isSlotInVisibleScrollViewport(
  slotEl: HTMLElement,
  scrollRoot: HTMLElement | null
): boolean {
  if (!scrollRoot) return true
  const rootRect = scrollRoot.getBoundingClientRect()
  if (rootRect.height <= 0 || rootRect.width <= 0) return true
  const slotRect = slotEl.getBoundingClientRect()
  if (slotRect.height <= 0) return true
  return slotRect.bottom > rootRect.top && slotRect.top < rootRect.bottom
}

/** 归类一批 deleteBatch 返回结果，兜底把未返回归属的 id 记入失败。 */
function partitionBatchChunkResult(
  chunkIds: readonly string[],
  outcome: VaultDeleteBatchOutcome
): { succeeded: string[]; failed: string[] } {
  const succeededSet = new Set<string>([...outcome.deletedIds, ...outcome.notFoundIds])
  const failedSet = new Set<string>(outcome.failedIds)
  const succeeded: string[] = []
  const failed: string[] = []
  for (const id of chunkIds) {
    if (succeededSet.has(id) && !failedSet.has(id)) {
      succeeded.push(id)
    } else {
      failed.push(id)
    }
  }
  return { succeeded, failed }
}

/**
 * 执行批量删除碎纸。动画关 / reduced-motion：直达结果。
 * signal abort = 用户中止删除（取消所有在播动画、清理 portal，当前块收尾后停后续分块，统一移除已成功项）。
 */
export async function runVaultDeleteShredder(
  items: readonly VaultDeleteShredItem[],
  hooks: VaultDeleteShredHooks,
  signal?: AbortSignal
): Promise<VaultDeleteShredResult> {
  const total = items.length
  let successCount = 0
  let failCount = 0
  const failedIds: string[] = []
  const succeededIds: string[] = []
  const animEnabled = interfaceAnimationEnabled()
  const scrollRoot = hooks.getScrollRoot()
  const activeRuntimes: ListShredRuntime[] = []
  let visibleShredIndex = 0
  const batchStartedAt = performance.now()

  const emitProgress = (): void => {
    hooks.onProgress?.(successCount + failCount, total, failCount)
  }

  const buildResult = (): VaultDeleteShredResult => {
    const settled = new Set<string>([...succeededIds, ...failedIds])
    const remainingIds = items.map(item => item.id).filter(id => !settled.has(id))
    return {
      successCount,
      failCount,
      failedIds,
      aborted: Boolean(signal?.aborted) && remainingIds.length > 0,
      remainingIds
    }
  }

  const removeSucceededLocally = (ids: readonly string[]): void => {
    if (ids.length === 0) return
    if (hooks.removeLocallyBatch) {
      hooks.removeLocallyBatch(ids)
      return
    }
    for (const id of ids) {
      hooks.removeLocally(id)
    }
  }

  const launchVisibleShred = (
    item: VaultDeleteShredItem,
    els: { slotEl: HTMLElement; cardEl: HTMLElement }
  ): void => {
    const startDelayMs = visibleShredIndex * LIST_ROW_STAGGER_MS
    visibleShredIndex += 1
    const elapsed = performance.now() - batchStartedAt
    const remainingCap = Math.max(0, listBatchTotalMs(Math.max(1, visibleShredIndex)) - elapsed)
    // 封顶：若已无预算则只计数，待整批收尾统一移除
    if (remainingCap < 120) {
      return
    }

    const runtime = playListRowShred({
      slotEl: els.slotEl,
      cardEl: els.cardEl,
      spec: item.spec,
      rowSeed: visibleShredIndex,
      startDelayMs: Math.min(startDelayMs, 400),
      scrollRoot,
      ...(signal ? { signal } : {})
    })
    activeRuntimes.push(runtime)
  }

  const executeBatchChunk = async (
    chunkIds: readonly string[]
  ): Promise<{ succeeded: string[]; failed: string[] }> => {
    try {
      const outcome = await hooks.deleteBatch!(chunkIds, total)
      return partitionBatchChunkResult(chunkIds, outcome)
    } catch {
      return { succeeded: [], failed: [...chunkIds] }
    }
  }

  const useBatchApi = Boolean(hooks.deleteBatch) && items.length > 1

  if (useBatchApi) {
    const rawChunkSize = hooks.batchChunkSize ?? VAULT_DELETE_BATCH_DEFAULT_CHUNK_SIZE
    const chunkSize = Number.isFinite(rawChunkSize)
      ? Math.max(1, Math.trunc(rawChunkSize))
      : VAULT_DELETE_BATCH_DEFAULT_CHUNK_SIZE

    if (!animEnabled) {
      for (let offset = 0; offset < items.length; offset += chunkSize) {
        if (signal?.aborted) break
        const chunkIds = items.slice(offset, offset + chunkSize).map(item => item.id)
        const { succeeded, failed } = await executeBatchChunk(chunkIds)
        successCount += succeeded.length
        succeededIds.push(...succeeded)
        failCount += failed.length
        failedIds.push(...failed)
        for (const id of failed) {
          hooks.markFailed(id)
        }
        removeSucceededLocally(succeeded)
        emitProgress()
      }
      return buildResult()
    }

    // 动画开：先拆出当前视口内可见行与屏外行
    const visibleEntries: Array<{
      item: VaultDeleteShredItem
      els: { slotEl: HTMLElement; cardEl: HTMLElement }
    }> = []
    const offscreenItems: VaultDeleteShredItem[] = []

    for (const item of items) {
      const els = hooks.findRowEls(item.id)
      if (els && isSlotInVisibleScrollViewport(els.slotEl, scrollRoot)) {
        visibleEntries.push({ item, els })
      } else {
        offscreenItems.push(item)
      }
    }

    // 1. 屏内可见行：分块批量落库，成功行立刻启动碎纸动画
    for (let offset = 0; offset < visibleEntries.length; offset += chunkSize) {
      if (signal?.aborted) break
      const slice = visibleEntries.slice(offset, offset + chunkSize)
      const entryById = new Map(slice.map(entry => [entry.item.id, entry]))
      const { succeeded, failed } = await executeBatchChunk(slice.map(entry => entry.item.id))

      successCount += succeeded.length
      succeededIds.push(...succeeded)
      failCount += failed.length
      failedIds.push(...failed)

      for (const id of failed) {
        hooks.markFailed(id)
      }
      if (!signal?.aborted) {
        for (const id of succeeded) {
          const entry = entryById.get(id)
          if (entry) {
            launchVisibleShred(entry.item, entry.els)
          }
        }
      }
      emitProgress()
    }

    // 2. 屏外条目：按 chunkSize 批量软删，真实更新 done/total，仪式结束后统一移除
    for (let offset = 0; offset < offscreenItems.length; offset += chunkSize) {
      if (signal?.aborted) break
      const chunkIds = offscreenItems.slice(offset, offset + chunkSize).map(item => item.id)
      const { succeeded, failed } = await executeBatchChunk(chunkIds)

      successCount += succeeded.length
      succeededIds.push(...succeeded)
      failCount += failed.length
      failedIds.push(...failed)

      for (const id of failed) {
        hooks.markFailed(id)
      }
      emitProgress()
    }
  } else {
    for (const item of items) {
      if (signal?.aborted) break

      const outcome = await hooks.deleteOne(item.id)
      if (outcome === 'fail') {
        failCount += 1
        failedIds.push(item.id)
        hooks.markFailed(item.id)
        emitProgress()
        continue
      }

      // ok / not_found 均视为成功移除
      successCount += 1
      succeededIds.push(item.id)

      if (!animEnabled || signal?.aborted) {
        hooks.removeLocally(item.id)
        emitProgress()
        continue
      }

      const els = hooks.findRowEls(item.id)
      // 虚拟窗外或 overscan 屏外行：只计数，待整批仪式结束统一 removeLocally（不提前抽塌列表）
      if (!els || !isSlotInVisibleScrollViewport(els.slotEl, scrollRoot)) {
        emitProgress()
        continue
      }

      launchVisibleShred(item, els)
      emitProgress()
    }
  }

  // 等待全部在播行完成三步+堆积停留（或到总封顶 / 用户跳过），再统一移除成功行避免中途塌陷
  if (animEnabled) {
    if (activeRuntimes.length > 0 && !signal?.aborted) {
      const cap = listBatchTotalMs(visibleShredIndex)
      let capTimer = 0
      await Promise.race([
        Promise.all(activeRuntimes.map(r => r.done)),
        new Promise<void>(resolve => {
          const left = Math.max(0, cap - (performance.now() - batchStartedAt))
          capTimer = window.setTimeout(resolve, left)
        })
      ])
      if (capTimer) window.clearTimeout(capTimer)
      // 封顶命中时收清仍在跑的 portal，防止孤儿叠层残留
      for (const rt of activeRuntimes) {
        rt.cancel()
      }
    } else if (activeRuntimes.length > 0 && signal?.aborted) {
      for (const rt of activeRuntimes) {
        rt.cancel()
      }
    }

    // 统一收拢：所有已成功项（含屏内已演完与屏外计数项）在 portal 销毁后一次性本地移除
    if (hooks.removeLocallyBatch) {
      if (succeededIds.length > 0) {
        hooks.removeLocallyBatch(succeededIds)
      }
    } else {
      for (const id of succeededIds) {
        hooks.removeLocally(id)
      }
    }
    emitProgress()
  }

  return buildResult()
}
