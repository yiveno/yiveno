import { describe, expect, it } from 'vitest'

import {
  isSelectionToolbarStatusLocked,
  shouldDismissToolbarOnScroll,
  shouldEvaluateSelectionWhileFeedback,
  shouldPreemptStatusFeedbackForNewSelection,
  shouldRepositionToolbarOnScroll
} from '@/content/selection-toolbar/selection-toolbar-guards'

describe('selection-toolbar-guards', () => {
  it('isSelectionToolbarStatusLocked 覆盖 saving/saved/error', () => {
    expect(isSelectionToolbarStatusLocked('idle')).toBe(false)
    expect(isSelectionToolbarStatusLocked('saving')).toBe(true)
    expect(isSelectionToolbarStatusLocked('saved')).toBe(true)
    expect(isSelectionToolbarStatusLocked('error')).toBe(true)
  })

  it('已保存态出现新有效选区 → 抢占并继续评估（出菜单）', () => {
    expect(
      shouldPreemptStatusFeedbackForNewSelection({
        buttonState: 'saved',
        uiMode: 'actions',
        hasValidNewSelection: true
      })
    ).toBe(true)
    expect(
      shouldEvaluateSelectionWhileFeedback({
        buttonState: 'saved',
        uiMode: 'actions',
        hasValidNewSelection: true
      })
    ).toBe(true)
  })

  it('回响展示中（仍为 saved 态）新有效选区 → 抢占并继续评估', () => {
    // 回响 UI 叠在 saved 反馈窗口上；buttonState 仍为 saved
    expect(
      shouldPreemptStatusFeedbackForNewSelection({
        buttonState: 'saved',
        uiMode: 'actions',
        hasValidNewSelection: true
      })
    ).toBe(true)
    expect(
      shouldEvaluateSelectionWhileFeedback({
        buttonState: 'saved',
        uiMode: 'actions',
        hasValidNewSelection: true
      })
    ).toBe(true)
  })

  it('附注输入中不抢占（idle+note；已保存回执仍可抢占）', () => {
    expect(
      shouldEvaluateSelectionWhileFeedback({
        buttonState: 'idle',
        uiMode: 'note',
        hasValidNewSelection: true
      })
    ).toBe(false)
    expect(
      shouldPreemptStatusFeedbackForNewSelection({
        buttonState: 'idle',
        uiMode: 'note',
        hasValidNewSelection: true
      })
    ).toBe(false)
    // 附注保存后 uiMode 可能仍为 note，但已是回执 → 新选区应抢占
    expect(
      shouldPreemptStatusFeedbackForNewSelection({
        buttonState: 'saved',
        uiMode: 'note',
        hasValidNewSelection: true
      })
    ).toBe(true)
    expect(
      shouldEvaluateSelectionWhileFeedback({
        buttonState: 'saved',
        uiMode: 'note',
        hasValidNewSelection: true
      })
    ).toBe(true)
  })

  it('无新选区时不抢占已保存回执（时长/回响/hover 保持）', () => {
    expect(
      shouldPreemptStatusFeedbackForNewSelection({
        buttonState: 'saved',
        uiMode: 'actions',
        hasValidNewSelection: false
      })
    ).toBe(false)
    expect(
      shouldEvaluateSelectionWhileFeedback({
        buttonState: 'saved',
        uiMode: 'actions',
        hasValidNewSelection: false
      })
    ).toBe(false)
  })

  it('saving 中不抢占', () => {
    expect(
      shouldPreemptStatusFeedbackForNewSelection({
        buttonState: 'saving',
        uiMode: 'actions',
        hasValidNewSelection: true
      })
    ).toBe(false)
    expect(
      shouldEvaluateSelectionWhileFeedback({
        buttonState: 'saving',
        uiMode: 'actions',
        hasValidNewSelection: true
      })
    ).toBe(false)
  })

  it('shouldDismissToolbarOnScroll 附注模式不收起', () => {
    expect(
      shouldDismissToolbarOnScroll({
        statusLocked: false,
        uiMode: 'note'
      })
    ).toBe(false)
  })

  it('shouldDismissToolbarOnScroll 框选确认层不收起', () => {
    expect(
      shouldDismissToolbarOnScroll({
        statusLocked: false,
        uiMode: 'region_confirm'
      })
    ).toBe(false)
  })

  it('shouldDismissToolbarOnScroll 状态锁定时不收起', () => {
    expect(
      shouldDismissToolbarOnScroll({
        statusLocked: true,
        uiMode: 'actions'
      })
    ).toBe(false)
  })

  it('shouldDismissToolbarOnScroll 默认操作态应收起', () => {
    expect(
      shouldDismissToolbarOnScroll({
        statusLocked: false,
        uiMode: 'actions'
      })
    ).toBe(true)
  })

  it('shouldRepositionToolbarOnScroll 附注模式应跟随、锁定时不跟随', () => {
    expect(
      shouldRepositionToolbarOnScroll({
        statusLocked: false,
        uiMode: 'note'
      })
    ).toBe(true)
    expect(
      shouldRepositionToolbarOnScroll({
        statusLocked: true,
        uiMode: 'note'
      })
    ).toBe(false)
    expect(
      shouldRepositionToolbarOnScroll({
        statusLocked: false,
        uiMode: 'actions'
      })
    ).toBe(false)
  })
})
