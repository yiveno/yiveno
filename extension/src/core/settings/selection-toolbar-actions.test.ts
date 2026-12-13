import { describe, expect, it } from 'vitest'

import {
  applySelectionToolbarEnabledFalseMigration,
  buildSelectionToolbarSettingsRows,
  DEFAULT_SELECTION_TOOLBAR_ACTIONS,
  deriveSelectionToolbarEnabled,
  moveSelectionToolbarAction,
  reorderSelectionToolbarActions,
  resolveSelectionToolbarActionsForWrite,
  sanitizeSelectionToolbarActions,
  setSelectionToolbarActionVisible
} from '@/core/settings/selection-toolbar-actions'

describe('selection-toolbar-actions', () => {
  it('默认 save→find→note 全可见', () => {
    expect(DEFAULT_SELECTION_TOOLBAR_ACTIONS).toEqual([
      { id: 'save', visible: true },
      { id: 'find', visible: true },
      { id: 'note', visible: true }
    ])
    expect(deriveSelectionToolbarEnabled(DEFAULT_SELECTION_TOOLBAR_ACTIONS)).toBe(true)
  })

  it('缺省 / 非数组 → 补默认全可见', () => {
    expect(sanitizeSelectionToolbarActions(undefined).actions).toEqual([
      { id: 'save', visible: true },
      { id: 'find', visible: true },
      { id: 'note', visible: true }
    ])
    expect(sanitizeSelectionToolbarActions(null).actions).toEqual([
      { id: 'save', visible: true },
      { id: 'find', visible: true },
      { id: 'note', visible: true }
    ])
    expect(sanitizeSelectionToolbarActions({}).actions).toEqual([
      { id: 'save', visible: true },
      { id: 'find', visible: true },
      { id: 'note', visible: true }
    ])
  })

  it('未知 id 丢弃；重复保首；旧两动作缺 find 插第二位', () => {
    const result = sanitizeSelectionToolbarActions([
      { id: 'note', visible: false },
      { id: 'copy', visible: true },
      { id: 'note', visible: true },
      { id: 'save', visible: true }
    ])
    expect(result.actions).toEqual([
      { id: 'note', visible: false },
      { id: 'find', visible: true },
      { id: 'save', visible: true }
    ])
    expect(result.usedFallback).toBe(false)
  })

  it('保留配置顺序（含 find 换位）', () => {
    expect(
      sanitizeSelectionToolbarActions([
        { id: 'note', visible: true },
        { id: 'save', visible: false },
        { id: 'find', visible: true }
      ]).actions
    ).toEqual([
      { id: 'note', visible: true },
      { id: 'save', visible: false },
      { id: 'find', visible: true }
    ])
  })

  it('读路径全关 → 保留全关（不回落）', () => {
    const result = sanitizeSelectionToolbarActions([
      { id: 'save', visible: false },
      { id: 'find', visible: false },
      { id: 'note', visible: false }
    ])
    expect(result.allHidden).toBe(true)
    expect(result.usedFallback).toBe(false)
    expect(result.actions).toEqual([
      { id: 'save', visible: false },
      { id: 'find', visible: false },
      { id: 'note', visible: false }
    ])
    expect(deriveSelectionToolbarEnabled(result.actions)).toBe(false)
  })

  it('写路径全关 → 允许持久化', () => {
    const result = resolveSelectionToolbarActionsForWrite([
      { id: 'save', visible: false },
      { id: 'find', visible: false },
      { id: 'note', visible: false }
    ])
    expect(result).toEqual({
      ok: true,
      actions: [
        { id: 'save', visible: false },
        { id: 'find', visible: false },
        { id: 'note', visible: false }
      ]
    })
  })

  it('只剩 find 可见可持久化', () => {
    const result = resolveSelectionToolbarActionsForWrite([
      { id: 'save', visible: false },
      { id: 'find', visible: true },
      { id: 'note', visible: false }
    ])
    expect(result.ok).toBe(true)
    expect(result.actions).toEqual([
      { id: 'save', visible: false },
      { id: 'find', visible: true },
      { id: 'note', visible: false }
    ])
  })

  it('旧总开关 false 迁移：全取消保序', () => {
    expect(
      applySelectionToolbarEnabledFalseMigration([
        { id: 'note', visible: true },
        { id: 'find', visible: true },
        { id: 'save', visible: false }
      ])
    ).toEqual([
      { id: 'note', visible: false },
      { id: 'find', visible: false },
      { id: 'save', visible: false }
    ])
  })

  it('设置页行序：与配置表一致（含 find）', () => {
    expect(buildSelectionToolbarSettingsRows(DEFAULT_SELECTION_TOOLBAR_ACTIONS)).toEqual([
      { kind: 'action', action: { id: 'save', visible: true } },
      { kind: 'action', action: { id: 'find', visible: true } },
      { kind: 'action', action: { id: 'note', visible: true } }
    ])
  })

  it('可见性写路径：关最后一条 → 全关可持久化', () => {
    expect(
      setSelectionToolbarActionVisible(
        [
          { id: 'save', visible: false },
          { id: 'find', visible: false },
          { id: 'note', visible: true }
        ],
        'note',
        false
      )
    ).toEqual({
      ok: true,
      actions: [
        { id: 'save', visible: false },
        { id: 'find', visible: false },
        { id: 'note', visible: false }
      ]
    })
  })

  it('排序写路径：上/下移；拖拽 reorder', () => {
    expect(moveSelectionToolbarAction(DEFAULT_SELECTION_TOOLBAR_ACTIONS, 'save', 'up')).toBeNull()
    expect(moveSelectionToolbarAction(DEFAULT_SELECTION_TOOLBAR_ACTIONS, 'save', 'down')).toEqual([
      { id: 'find', visible: true },
      { id: 'save', visible: true },
      { id: 'note', visible: true }
    ])
    expect(
      reorderSelectionToolbarActions(DEFAULT_SELECTION_TOOLBAR_ACTIONS, ['note', 'save', 'find'])
    ).toEqual([
      { id: 'note', visible: true },
      { id: 'save', visible: true },
      { id: 'find', visible: true }
    ])
  })
})
