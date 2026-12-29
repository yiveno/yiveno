/**
 * 金库批量删除碎纸编排：逐条 API 成功才碎屏内行；失败标红；屏外只计数。
 */

import {
  isListRowInScrollView,
  playListRowShred,
  type ListShredRowSpec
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
  /** 查找行槽与卡片面；无则视为屏外 */
  findRowEls: (id: string) => { slotEl: HTMLElement; cardEl: HTMLElement } | null
  /** 列表滚动根（判屏内） */
  getScrollRoot: () => HTMLElement | null
  /** 成功删除后从本地列表移除（可在碎完或即时） */
  removeLocally: (id: string) => void
  /** 失败行原地标红 */
  markFailed: (id: string) => void
  onProgress?: (done: number, total: number, failCount: number) => void
}

export type VaultDeleteShredResult = {
  successCount: number
  failCount: number
  failedIds: string[]
}

/**
 * 执行批量删除碎纸。动画关 / reduced-motion：直达结果。
 * signal abort = 用户跳过（已成功的仍移除，进行中取消动画）。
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
  const animEnabled = interfaceAnimationEnabled()
  const scrollRoot = hooks.getScrollRoot()
  const pendingShreds: Promise<void>[] = []
  let visibleShredIndex = 0
  const batchStartedAt = performance.now()

  for (const item of items) {
    if (signal?.aborted) break

    const outcome = await hooks.deleteOne(item.id)
    if (outcome === 'fail') {
      failCount += 1
      failedIds.push(item.id)
      hooks.markFailed(item.id)
      hooks.onProgress?.(successCount, total, failCount)
      continue
    }

    // ok / not_found 均视为成功移除
    successCount += 1
    const els = hooks.findRowEls(item.id)
    const inView =
      animEnabled &&
      els != null &&
      scrollRoot != null &&
      isListRowInScrollView(els.slotEl, scrollRoot)

    if (!inView || !els) {
      hooks.removeLocally(item.id)
      hooks.onProgress?.(successCount, total, failCount)
      continue
    }

    const startDelayMs = visibleShredIndex * LIST_ROW_STAGGER_MS
    visibleShredIndex += 1
    const elapsed = performance.now() - batchStartedAt
    const remainingCap = Math.max(0, listBatchTotalMs(Math.max(1, visibleShredIndex)) - elapsed)
    // 封顶：若已无预算则跳过动画直接移除
    if (remainingCap < 120) {
      hooks.removeLocally(item.id)
      hooks.onProgress?.(successCount, total, failCount)
      continue
    }

    const runtime = playListRowShred({
      slotEl: els.slotEl,
      cardEl: els.cardEl,
      spec: item.spec,
      rowSeed: visibleShredIndex,
      startDelayMs: Math.min(startDelayMs, 400),
      ...(signal ? { signal } : {})
    })
    pendingShreds.push(
      runtime.done.then(() => {
        hooks.removeLocally(item.id)
        hooks.onProgress?.(successCount, total, failCount)
      })
    )
    hooks.onProgress?.(successCount, total, failCount)
  }

  if (pendingShreds.length > 0 && !signal?.aborted) {
    const cap = listBatchTotalMs(visibleShredIndex)
    await Promise.race([
      Promise.all(pendingShreds),
      new Promise<void>(resolve => {
        const left = Math.max(0, cap - (performance.now() - batchStartedAt))
        window.setTimeout(resolve, left)
      })
    ])
  } else if (pendingShreds.length > 0 && signal?.aborted) {
    // 跳过：取消动画后仍移除已成功项（play 的 abort 会 resolve；确保本地已清）
    for (const item of items) {
      if (!failedIds.includes(item.id)) {
        hooks.removeLocally(item.id)
      }
    }
  }

  return { successCount, failCount, failedIds }
}
