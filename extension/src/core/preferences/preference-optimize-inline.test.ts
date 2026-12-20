/**
 * 优化表达内联应用 / 跳过 / 回退清态。
 */
import { describe, expect, it } from 'vitest'

import {
  decideOptimizeInlineArrival,
  shouldClearOptimizeRevertAfterSave,
  shouldScheduleDebouncedAutosave
} from '@/core/preferences/preference-optimize-inline'

describe('decideOptimizeInlineArrival', () => {
  it('草稿相对快照已改 → skip，不覆盖', () => {
    expect(
      decideOptimizeInlineArrival({
        currentDraft: 'user edited while waiting',
        snapshotAtRequest: 'original note',
        optimizedText: 'polished note',
        maxTextLength: 20000
      })
    ).toEqual({ kind: 'skip' })
  })

  it('仅首尾空白差异仍视为未改 → apply', () => {
    expect(
      decideOptimizeInlineArrival({
        currentDraft: '  same body  ',
        snapshotAtRequest: 'same body',
        optimizedText: 'polished',
        maxTextLength: 20000
      })
    ).toEqual({
      kind: 'apply',
      nextDraft: 'polished',
      revertTo: 'same body'
    })
  })

  it('改写超上限 → reject_too_long', () => {
    expect(
      decideOptimizeInlineArrival({
        currentDraft: 'short',
        snapshotAtRequest: 'short',
        optimizedText: 'x'.repeat(21),
        maxTextLength: 20
      })
    ).toEqual({ kind: 'reject_too_long' })
  })

  it('未改且未超限 → apply，revertTo 用发起快照', () => {
    expect(
      decideOptimizeInlineArrival({
        currentDraft: 'hello world',
        snapshotAtRequest: 'hello world',
        optimizedText: 'Hello world.',
        maxTextLength: 20000
      })
    ).toEqual({
      kind: 'apply',
      nextDraft: 'Hello world.',
      revertTo: 'hello world'
    })
  })
})

describe('shouldClearOptimizeRevertAfterSave', () => {
  it('有回退且保存成功 → 清', () => {
    expect(shouldClearOptimizeRevertAfterSave({ revertPending: true, saveSucceeded: true })).toBe(
      true
    )
  })

  it('保存失败 → 不清', () => {
    expect(shouldClearOptimizeRevertAfterSave({ revertPending: true, saveSucceeded: false })).toBe(
      false
    )
  })

  it('无回退态 → 不清', () => {
    expect(shouldClearOptimizeRevertAfterSave({ revertPending: false, saveSucceeded: true })).toBe(
      false
    )
  })
})

describe('shouldScheduleDebouncedAutosave（待确认态）', () => {
  it('待确认 + dirty → 不排队防抖（回退不被提前清）', () => {
    expect(
      shouldScheduleDebouncedAutosave({ draftDirty: true, optimizePendingConfirm: true })
    ).toBe(false)
  })

  it('无待确认 + dirty → 正常防抖', () => {
    expect(
      shouldScheduleDebouncedAutosave({ draftDirty: true, optimizePendingConfirm: false })
    ).toBe(true)
  })

  it('待确认但未 dirty → 不排队', () => {
    expect(
      shouldScheduleDebouncedAutosave({ draftDirty: false, optimizePendingConfirm: true })
    ).toBe(false)
  })

  it('普通编辑 idle → 不排队', () => {
    expect(
      shouldScheduleDebouncedAutosave({ draftDirty: false, optimizePendingConfirm: false })
    ).toBe(false)
  })
})
