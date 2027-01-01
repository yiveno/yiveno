/**
 * 金库批量删除确认窗真实进度：分子=已完成（成功+失败），分母=选中总数。
 * 仅由完成事件驱动；禁定时器假推进 / 百分比估算。
 */

import type { InjectionKey, Ref } from 'vue'

/** 批删（选中数>1）进行中：媒体条推迟 vaultRevision 盘点，批末统一一次。 */
export const VAULT_BATCH_DELETE_SUPPRESS_INVENTORY_KEY: InjectionKey<Ref<boolean>> = Symbol(
  'vaultBatchDeleteSuppressInventory'
)

/** 进度比 0–1；分母≤0 时为 0。 */
export function vaultBatchDeleteProgressRatio(done: number, total: number): number {
  if (!Number.isFinite(done) || !Number.isFinite(total) || total <= 0) {
    return 0
  }
  return Math.min(1, Math.max(0, done / total))
}

/** 失败数 >0 才在进度区显红字。 */
export function shouldShowVaultBatchDeleteFailCount(failCount: number): boolean {
  return Number.isFinite(failCount) && failCount > 0
}
