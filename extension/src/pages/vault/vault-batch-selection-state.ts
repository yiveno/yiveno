/**
 * Vault 批量选中状态（方案 B）：explicit ID 集 / all-matching（筛选描述符 + 排除集 + 快照水位）。
 * 全选不物化匹配全集；执行端（删/导/计数）按描述符扫 IDB 并校验水位。
 */

import type { VaultTypeFilter } from '@/core/memory/vault-tabs'

/** 可序列化筛选描述符（与 SW 重放同口径）。 */
export type VaultBatchFilterDescriptor = {
  /** 编辑态仅 all / text_excerpt；bookmark tab 不可进批量选中。 */
  filter: Exclude<VaultTypeFilter, 'bookmark'>
  /** 已生效查找词；空串 = 浏览态。 */
  query: string
  /** 浏览态排序；搜索态保留字段以便往返一致。 */
  sort: 'newest' | 'oldest'
}

/** 全选瞬间快照水位：之后新导入匹配项不入选。 */
export type VaultBatchSelectionSnapshot = {
  /** 全选瞬间 vaultRevision（辅助校验 / 诊断）。 */
  vaultRevision: number
  /** 全选瞬间时钟 ISO；执行端用 item.savedAt ?? createdAt <= capturedAt。 */
  capturedAt: string
}

export type VaultBatchSelectionExplicit = {
  mode: 'explicit'
  selectedIds: ReadonlySet<string>
}

export type VaultBatchSelectionAllMatching = {
  mode: 'all-matching'
  filter: VaultBatchFilterDescriptor
  excludedIds: ReadonlySet<string>
  snapshot: VaultBatchSelectionSnapshot
  /** 全选瞬间已知匹配可选项数（listTotal / selectableExcerptCount），供即时已选数。 */
  matchingCountAtSelect: number
}

export type VaultBatchSelectionState = VaultBatchSelectionExplicit | VaultBatchSelectionAllMatching

/** 复制条数软顶：超出提示，不静默截断。 */
export const VAULT_BATCH_COPY_MAX_ITEMS = 500 as const

export function createEmptyVaultBatchSelection(): VaultBatchSelectionExplicit {
  return { mode: 'explicit', selectedIds: new Set() }
}

export function createVaultBatchFilterDescriptor(input: {
  filter: VaultTypeFilter
  query: string
  sort?: 'newest' | 'oldest'
}): VaultBatchFilterDescriptor | null {
  if (input.filter === 'bookmark') {
    return null
  }
  return {
    filter: input.filter,
    query: input.query.trim(),
    sort: input.sort ?? 'newest'
  }
}

/** 条目是否落在全选水位内（新导入 / 水位后写入不入选）。 */
export function isVaultBatchItemWithinSnapshot(
  item: { savedAt?: string | undefined; createdAt?: string | undefined },
  snapshot: VaultBatchSelectionSnapshot
): boolean {
  const stamp = item.savedAt ?? item.createdAt
  if (!stamp) {
    return false
  }
  return stamp <= snapshot.capturedAt
}

/** 行勾选态：explicit 看 ID 集；all-matching 看排除集 + 水位。 */
export function isVaultBatchRowSelected(
  state: VaultBatchSelectionState,
  row: { id: string; savedAt?: string | undefined; createdAt?: string | undefined }
): boolean {
  if (state.mode === 'explicit') {
    return state.selectedIds.has(row.id)
  }
  if (state.excludedIds.has(row.id)) {
    return false
  }
  return isVaultBatchItemWithinSnapshot(row, state.snapshot)
}

/** 已选数：explicit=集大小；all-matching=快照匹配数−排除数（下限 0）。 */
export function countVaultBatchSelection(state: VaultBatchSelectionState): number {
  if (state.mode === 'explicit') {
    return state.selectedIds.size
  }
  return Math.max(0, state.matchingCountAtSelect - state.excludedIds.size)
}

/** 是否处于「当前筛选已全选」展示态（all-matching 且排除集空）。 */
export function isVaultBatchAllMatchingSelected(state: VaultBatchSelectionState): boolean {
  return state.mode === 'all-matching' && state.excludedIds.size === 0
}

/**
 * 全选 / 取消全选同钮：
 * - 已全选（all-matching 空排除）→ 清空；
 * - 否则 → all-matching（零物化 ID）。
 */
export function applyVaultBatchSelectAllOrClearMode(
  state: VaultBatchSelectionState,
  input: {
    filter: VaultBatchFilterDescriptor
    snapshot: VaultBatchSelectionSnapshot
    matchingCountAtSelect: number
  }
): VaultBatchSelectionState {
  if (isVaultBatchAllMatchingSelected(state)) {
    return createEmptyVaultBatchSelection()
  }
  return {
    mode: 'all-matching',
    filter: input.filter,
    excludedIds: new Set(),
    snapshot: input.snapshot,
    matchingCountAtSelect: Math.max(0, Math.floor(input.matchingCountAtSelect))
  }
}

/**
 * 反选（模式翻转）：
 * - all-matching 无排除 → 清空；
 * - all-matching 有排除 → **只选排除集**（转 explicit）；
 * - explicit → all-matching + 排除当前已选。
 */
export function invertVaultBatchSelection(
  state: VaultBatchSelectionState,
  input: {
    filter: VaultBatchFilterDescriptor
    snapshot: VaultBatchSelectionSnapshot
    matchingCountAtSelect: number
  }
): VaultBatchSelectionState {
  if (state.mode === 'all-matching') {
    if (state.excludedIds.size === 0) {
      return createEmptyVaultBatchSelection()
    }
    return { mode: 'explicit', selectedIds: new Set(state.excludedIds) }
  }
  return {
    mode: 'all-matching',
    filter: input.filter,
    excludedIds: new Set(state.selectedIds),
    snapshot: input.snapshot,
    matchingCountAtSelect: Math.max(0, Math.floor(input.matchingCountAtSelect))
  }
}

/** 勾选切换：explicit 改 ID 集；all-matching 改排除集。 */
export function toggleVaultBatchSelectionId(
  state: VaultBatchSelectionState,
  id: string
): VaultBatchSelectionState {
  if (state.mode === 'explicit') {
    const next = new Set(state.selectedIds)
    if (next.has(id)) {
      next.delete(id)
    } else {
      next.add(id)
    }
    return { mode: 'explicit', selectedIds: next }
  }
  const nextExcluded = new Set(state.excludedIds)
  if (nextExcluded.has(id)) {
    nextExcluded.delete(id)
  } else {
    nextExcluded.add(id)
  }
  return { ...state, excludedIds: nextExcluded }
}

/** 从选中态移除已删除 id（成功删后收敛 UI）。 */
export function removeIdsFromVaultBatchSelection(
  state: VaultBatchSelectionState,
  ids: readonly string[]
): VaultBatchSelectionState {
  if (ids.length === 0) {
    return state
  }
  const idSet = new Set(ids)
  if (state.mode === 'explicit') {
    let changed = false
    const next = new Set(state.selectedIds)
    for (const id of idSet) {
      if (next.delete(id)) {
        changed = true
      }
    }
    return changed ? { mode: 'explicit', selectedIds: next } : state
  }
  let excludedChanged = false
  const nextExcluded = new Set(state.excludedIds)
  for (const id of idSet) {
    if (nextExcluded.delete(id)) {
      excludedChanged = true
    }
  }
  const removedMatching = ids.length
  const nextMatching = Math.max(0, state.matchingCountAtSelect - removedMatching)
  if (!excludedChanged && nextMatching === state.matchingCountAtSelect) {
    return state
  }
  return {
    ...state,
    excludedIds: nextExcluded,
    matchingCountAtSelect: nextMatching
  }
}

/** 是否应提示复制条数超限。 */
export function shouldWarnVaultBatchCopyLimit(selectedCount: number): boolean {
  return selectedCount > VAULT_BATCH_COPY_MAX_ITEMS
}

/** 将 all-matching 状态序列化为 SW payload（排除集数组）。 */
export function serializeVaultBatchAllMatchingSelection(state: VaultBatchSelectionAllMatching): {
  filter: VaultBatchFilterDescriptor
  excludedIds: string[]
  snapshot: VaultBatchSelectionSnapshot
} {
  return {
    filter: state.filter,
    excludedIds: [...state.excludedIds],
    snapshot: state.snapshot
  }
}
