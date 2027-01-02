import { describe, expect, it } from 'vitest'

import {
  applyVaultBatchSelectAllOrClearMode,
  countVaultBatchSelection,
  createEmptyVaultBatchSelection,
  createVaultBatchFilterDescriptor,
  invertVaultBatchSelection,
  isVaultBatchAllMatchingSelected,
  isVaultBatchItemWithinSnapshot,
  isVaultBatchRowSelected,
  removeIdsFromVaultBatchSelection,
  shouldWarnVaultBatchCopyLimit,
  toggleVaultBatchSelectionId,
  VAULT_BATCH_COPY_MAX_ITEMS,
  type VaultBatchSelectionState
} from '@/pages/vault/vault-batch-selection-state'

const FILTER = createVaultBatchFilterDescriptor({
  filter: 'all',
  query: '',
  sort: 'newest'
})!

const SNAPSHOT = {
  vaultRevision: 7,
  capturedAt: '2027-01-02T05:00:00.000Z'
}

describe('vault-batch-selection-state', () => {
  it('全选瞬间进入 all-matching，零 ID 物化；再点取消全选清空', () => {
    const empty = createEmptyVaultBatchSelection()
    const selected = applyVaultBatchSelectAllOrClearMode(empty, {
      filter: FILTER,
      snapshot: SNAPSHOT,
      matchingCountAtSelect: 50_000
    })
    expect(selected.mode).toBe('all-matching')
    if (selected.mode !== 'all-matching') return
    expect(selected.excludedIds.size).toBe(0)
    expect(selected.matchingCountAtSelect).toBe(50_000)
    expect(countVaultBatchSelection(selected)).toBe(50_000)
    expect(isVaultBatchAllMatchingSelected(selected)).toBe(true)

    const cleared = applyVaultBatchSelectAllOrClearMode(selected, {
      filter: FILTER,
      snapshot: SNAPSHOT,
      matchingCountAtSelect: 50_000
    })
    expect(cleared).toEqual(createEmptyVaultBatchSelection())
  })

  it('全选后取消勾选进排除集；已选数减对应条数', () => {
    let state: VaultBatchSelectionState = applyVaultBatchSelectAllOrClearMode(
      createEmptyVaultBatchSelection(),
      { filter: FILTER, snapshot: SNAPSHOT, matchingCountAtSelect: 100 }
    )
    state = toggleVaultBatchSelectionId(state, 'e-1')
    state = toggleVaultBatchSelectionId(state, 'e-2')
    state = toggleVaultBatchSelectionId(state, 'e-3')
    expect(state.mode).toBe('all-matching')
    if (state.mode !== 'all-matching') return
    expect([...state.excludedIds].sort()).toEqual(['e-1', 'e-2', 'e-3'])
    expect(countVaultBatchSelection(state)).toBe(97)
    expect(isVaultBatchRowSelected(state, { id: 'e-1', savedAt: '2027-01-01T00:00:00.000Z' })).toBe(
      false
    )
    expect(isVaultBatchRowSelected(state, { id: 'e-9', savedAt: '2027-01-01T00:00:00.000Z' })).toBe(
      true
    )
  })

  it('水位后新导入行不入选', () => {
    const state = applyVaultBatchSelectAllOrClearMode(createEmptyVaultBatchSelection(), {
      filter: FILTER,
      snapshot: SNAPSHOT,
      matchingCountAtSelect: 10
    })
    expect(isVaultBatchItemWithinSnapshot({ savedAt: '2027-01-02T06:00:00.000Z' }, SNAPSHOT)).toBe(
      false
    )
    expect(
      isVaultBatchRowSelected(state, { id: 'new-1', savedAt: '2027-01-02T06:00:00.000Z' })
    ).toBe(false)
    expect(
      isVaultBatchRowSelected(state, { id: 'old-1', savedAt: '2027-01-02T05:00:00.000Z' })
    ).toBe(true)
  })

  it('反选：all-matching 无排除→清空；explicit→all-matching 排除已选；有排除→只选排除集', () => {
    const allMatching = applyVaultBatchSelectAllOrClearMode(createEmptyVaultBatchSelection(), {
      filter: FILTER,
      snapshot: SNAPSHOT,
      matchingCountAtSelect: 20
    })
    expect(
      invertVaultBatchSelection(allMatching, {
        filter: FILTER,
        snapshot: SNAPSHOT,
        matchingCountAtSelect: 20
      })
    ).toEqual(createEmptyVaultBatchSelection())

    const explicit: VaultBatchSelectionState = {
      mode: 'explicit',
      selectedIds: new Set(['a', 'b'])
    }
    const inverted = invertVaultBatchSelection(explicit, {
      filter: FILTER,
      snapshot: SNAPSHOT,
      matchingCountAtSelect: 20
    })
    expect(inverted.mode).toBe('all-matching')
    if (inverted.mode !== 'all-matching') return
    expect([...inverted.excludedIds].sort()).toEqual(['a', 'b'])
    expect(countVaultBatchSelection(inverted)).toBe(18)

    // 带排除集反选 = 只选排除集（转 explicit）
    let withExclusions: VaultBatchSelectionState = applyVaultBatchSelectAllOrClearMode(
      createEmptyVaultBatchSelection(),
      { filter: FILTER, snapshot: SNAPSHOT, matchingCountAtSelect: 100 }
    )
    withExclusions = toggleVaultBatchSelectionId(withExclusions, 'ex-1')
    withExclusions = toggleVaultBatchSelectionId(withExclusions, 'ex-2')
    expect(withExclusions.mode).toBe('all-matching')
    if (withExclusions.mode !== 'all-matching') return
    expect(countVaultBatchSelection(withExclusions)).toBe(98)

    const onlyExclusions = invertVaultBatchSelection(withExclusions, {
      filter: FILTER,
      snapshot: SNAPSHOT,
      matchingCountAtSelect: 100
    })
    expect(onlyExclusions.mode).toBe('explicit')
    if (onlyExclusions.mode !== 'explicit') return
    expect([...onlyExclusions.selectedIds].sort()).toEqual(['ex-1', 'ex-2'])
    expect(countVaultBatchSelection(onlyExclusions)).toBe(2)
  })

  it('explicit 勾选切换与删后收敛', () => {
    let state: VaultBatchSelectionState = createEmptyVaultBatchSelection()
    state = toggleVaultBatchSelectionId(state, 'e1')
    state = toggleVaultBatchSelectionId(state, 'e2')
    expect(countVaultBatchSelection(state)).toBe(2)
    state = removeIdsFromVaultBatchSelection(state, ['e1'])
    expect(state.mode).toBe('explicit')
    if (state.mode !== 'explicit') return
    expect([...state.selectedIds]).toEqual(['e2'])
  })

  it('复制超限提示阈值', () => {
    expect(shouldWarnVaultBatchCopyLimit(VAULT_BATCH_COPY_MAX_ITEMS)).toBe(false)
    expect(shouldWarnVaultBatchCopyLimit(VAULT_BATCH_COPY_MAX_ITEMS + 1)).toBe(true)
  })

  it('书签 tab 无法构造筛选描述符', () => {
    expect(createVaultBatchFilterDescriptor({ filter: 'bookmark', query: '' })).toBeNull()
  })
})
