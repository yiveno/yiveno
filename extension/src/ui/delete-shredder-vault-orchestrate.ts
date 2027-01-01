/**
 * 金库批量删除碎纸编排：逐条 API 成功才碎；失败标红。
 * 屏外 = 虚拟列表未挂 DOM 或位于滚动视口外 → 只计数延迟移除；
 * 仪式进行中严禁提前 removeLocally（避免列表提前上移塌陷、破坏在播槽位与 portal 对齐）。
 */

import {
  playListRowShred,
  type ListShredRowSpec,
  type ListShredRuntime
} from '@/ui/delete-shredder-list-play'
import { listBatchTotalMs, LIST_ROW_STAGGER_MS } from '@/ui/delete-shredder-ritual-physics'
import { interfaceAnimationEnabled } from '@/ui/interface-animation'

export type VaultDeleteShredItem = {
  id: string
  spec: ListShredRowSpec
}

export type VaultDeleteShredHooks = {
  /** 调删除 API；返回 ok / not_found / fail */
  deleteOne: (id: string) => Promise<'ok' | 'not_found' | 'fail'>
  /** 查找行槽与卡片面；无则视为屏外（虚拟窗外） */
  findRowEls: (id: string) => { slotEl: HTMLElement; cardEl: HTMLElement } | null
  /** 列表滚动根（用于准确判定 overscan 屏外行及跟随滚动） */
  getScrollRoot: () => HTMLElement | null
  /** 成功删除后从本地列表移除（有仪式则等整批仪式结束/跳过统一移除，零跳变） */
  removeLocally: (id: string) => void
  /** 失败行原地标红 */
  markFailed: (id: string) => void
  /**
   * 真实完成进度：done = 已完成数（成功+失败），total = 选中总数，failCount = 累计失败。
   * 仅在每条 deleteOne 结算后触发；禁定时器假推进。
   */
  onProgress?: (done: number, total: number, failCount: number) => void
}

export type VaultDeleteShredResult = {
  successCount: number
  failCount: number
  failedIds: string[]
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

/**
 * 执行批量删除碎纸。动画关 / reduced-motion：直达结果。
 * signal abort = 用户跳过（取消所有在播动画、清理 portal，统一移除已成功项）。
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

    const startDelayMs = visibleShredIndex * LIST_ROW_STAGGER_MS
    visibleShredIndex += 1
    const elapsed = performance.now() - batchStartedAt
    const remainingCap = Math.max(0, listBatchTotalMs(Math.max(1, visibleShredIndex)) - elapsed)
    // 封顶：若已无预算则只计数，待整批收尾统一移除
    if (remainingCap < 120) {
      emitProgress()
      continue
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
    emitProgress()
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
    for (const id of succeededIds) {
      hooks.removeLocally(id)
    }
    emitProgress()
  }

  return { successCount, failCount, failedIds }
}
