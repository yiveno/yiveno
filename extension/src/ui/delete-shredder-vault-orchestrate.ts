/**
 * 金库批量删除碎纸编排：逐条 API 成功才碎；失败标红。
 * 屏外 = 虚拟列表未挂 DOM（findRowEls null）→ 只计数移除；有行 DOM 且动画开 → 必播（不因
 * scrollRoot/相交误判立刻 remove，避免「跳过按钮在、行已塌、无切线纸条」）。
 */

import { playListRowShred, type ListShredRowSpec } from '@/ui/delete-shredder-list-play'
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
  /** 列表滚动根（保留钩子；编排不再用相交挡播） */
  getScrollRoot: () => HTMLElement | null
  /** 成功删除后从本地列表移除（有仪式则等 done） */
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
  // 保留调用：钩子侧可做滚动测量；编排不依赖返回值挡播
  void hooks.getScrollRoot()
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
    // 动画关、或行已不在 DOM（虚拟窗外）→ 即时本地移除
    if (!animEnabled || !els) {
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
