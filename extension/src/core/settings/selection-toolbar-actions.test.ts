import { describe, expect, it } from 'vitest'

import {
  DEFAULT_SELECTION_TOOLBAR_ACTIONS,
  resolveSelectionToolbarActionsForWrite,
  sanitizeSelectionToolbarActions,
  SELECTION_TOOLBAR_ACTIONS_ALL_HIDDEN_REASON
} from '@/core/settings/selection-toolbar-actions'

describe('selection-toolbar-actions', () => {
  it('默认 save→note 全可见', () => {
    expect(DEFAULT_SELECTION_TOOLBAR_ACTIONS).toEqual([
      { id: 'save', visible: true },
      { id: 'note', visible: true }
    ])
  })

  it('缺省 / 非数组 → 补默认全可见', () => {
    expect(sanitizeSelectionToolbarActions(undefined).actions).toEqual([
      { id: 'save', visible: true },
      { id: 'note', visible: true }
    ])
    expect(sanitizeSelectionToolbarActions(null).actions).toEqual([
      { id: 'save', visible: true },
      { id: 'note', visible: true }
    ])
    expect(sanitizeSelectionToolbarActions({}).actions).toEqual([
      { id: 'save', visible: true },
      { id: 'note', visible: true }
    ])
  })

  it('未知 id 丢弃；重复保首；缺项补默认', () => {
    const result = sanitizeSelectionToolbarActions([
      { id: 'note', visible: false },
      { id: 'copy', visible: true },
      { id: 'note', visible: true },
      { id: 'find', visible: true }
    ])
    expect(result.actions).toEqual([
      { id: 'note', visible: false },
      { id: 'save', visible: true }
    ])
    expect(result.usedFallback).toBe(false)
  })

  it('保留配置顺序（note 在前）', () => {
    expect(
      sanitizeSelectionToolbarActions([
        { id: 'note', visible: true },
        { id: 'save', visible: false }
      ]).actions
    ).toEqual([
      { id: 'note', visible: true },
      { id: 'save', visible: false }
    ])
  })

  it('读路径全关 → 回落默认并登记理由', () => {
    const result = sanitizeSelectionToolbarActions([
      { id: 'save', visible: false },
      { id: 'note', visible: false }
    ])
    expect(result.allHidden).toBe(true)
    expect(result.usedFallback).toBe(true)
    expect(result.fallbackReason).toBe(SELECTION_TOOLBAR_ACTIONS_ALL_HIDDEN_REASON)
    expect(result.actions).toEqual([
      { id: 'save', visible: true },
      { id: 'note', visible: true }
    ])
  })

  it('写路径全关 → 拒绝', () => {
    const result = resolveSelectionToolbarActionsForWrite([
      { id: 'save', visible: false },
      { id: 'note', visible: false }
    ])
    expect(result).toEqual({
      ok: false,
      reason: SELECTION_TOOLBAR_ACTIONS_ALL_HIDDEN_REASON
    })
  })

  it('写路径合法顺序与可见性可持久化', () => {
    const result = resolveSelectionToolbarActionsForWrite([
      { id: 'note', visible: true },
      { id: 'save', visible: false },
      { id: 'copy', visible: true }
    ])
    expect(result).toEqual({
      ok: true,
      actions: [
        { id: 'note', visible: true },
        { id: 'save', visible: false }
      ]
    })
  })
})
