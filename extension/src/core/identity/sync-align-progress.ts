/**
 * 开同步对齐段进度：开段总数（并集口径）+ 检查点分子封顶。
 *
 * 并集算法（开段仅有两侧计数、无 id 交集）：
 * - align_local：云空 → 并集 = 本机条数
 * - align_remote：本机同步面空 → 并集 = 云端条数
 * - align_merge：精确 |L∪R| 须 id；开段用 localCount+remoteCount 作**并集上界**；
 *   检查点用真实完成量推进（pull 条数 / merge 并集长度 / 写回满格），分子封顶 total。
 */

import type { SyncRuntimeProgressPhase } from '@/core/identity/sync-runtime'

export type AlignProgressBranch = Extract<
  SyncRuntimeProgressPhase,
  'align_local' | 'align_remote' | 'align_merge'
>

/** 开段总数：须 >0 才能 counted 出条（小库亦可见）。 */
export function resolveAlignOpenTotal(input: {
  branch: AlignProgressBranch
  localCount: number
  remoteCount: number
}): number {
  const local = Math.max(0, Math.floor(input.localCount))
  const remote = Math.max(0, Math.floor(input.remoteCount))
  switch (input.branch) {
    case 'align_local':
      return Math.max(1, local)
    case 'align_remote':
      return Math.max(1, remote)
    case 'align_merge':
      return Math.max(1, local + remote)
  }
}

/** 检查点分子：非负且不超过开段 total（失败停位不跳满）。 */
export function clampAlignProcessed(processed: number, total: number): number {
  if (!Number.isFinite(processed) || !Number.isFinite(total) || total <= 0) {
    return 0
  }
  return Math.min(Math.max(0, Math.floor(processed)), Math.floor(total))
}

/**
 * 增量段开段计数（pull/push/asset）。
 * - knownTotal>0 → 新段 0/knownTotal
 * - 否则延续上一段 total（processed 不回退）
 * - 皆无 → null（禁止造假分母；调用方快速落定或不报条）
 */
export function resolveSegmentOpenCounts(input: {
  knownTotal: number | null | undefined
  previousTotal: number | null | undefined
  previousProcessed: number | null | undefined
}): { processed: number; total: number } | null {
  const known =
    typeof input.knownTotal === 'number' && Number.isFinite(input.knownTotal)
      ? Math.floor(input.knownTotal)
      : null
  if (known != null && known > 0) {
    return { processed: 0, total: known }
  }
  const prevTotal =
    typeof input.previousTotal === 'number' && Number.isFinite(input.previousTotal)
      ? Math.floor(input.previousTotal)
      : null
  if (prevTotal != null && prevTotal > 0) {
    const prevProcessed =
      typeof input.previousProcessed === 'number' && Number.isFinite(input.previousProcessed)
        ? Math.floor(input.previousProcessed)
        : 0
    return {
      processed: clampAlignProcessed(prevProcessed, prevTotal),
      total: prevTotal
    }
  }
  return null
}

/**
 * 增量 bootstrap：无已知 total、无上一段时，用 1 作最小分母保条不断（仅本轮首段）。
 * 真无可同步落定后由 clearProgress 收起，不算造假长进度。
 */
export function resolveSegmentBootstrapCounts(): { processed: number; total: number } {
  return { processed: 0, total: 1 }
}
