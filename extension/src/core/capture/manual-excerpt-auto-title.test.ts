/**
 * 手动摘录弹窗自动标题控制器：防抖、同内容、过期丢弃、用户锁、清空再武装、失败静默。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  ManualExcerptAutoTitleController,
  MANUAL_EXCERPT_TITLE_DEBOUNCE_MS,
  hasManualExcerptTitleSignal,
  normalizeManualExcerptTitleSignal
} from '@/core/capture/manual-excerpt-auto-title'

describe('normalizeManualExcerptTitleSignal / hasManualExcerptTitleSignal', () => {
  it('折叠空白；少于 4 字不触发', () => {
    expect(normalizeManualExcerptTitleSignal('  ab  cd  ')).toBe('ab cd')
    expect(hasManualExcerptTitleSignal('abc')).toBe(false)
    expect(hasManualExcerptTitleSignal('abcd')).toBe(true)
    expect(hasManualExcerptTitleSignal('一二三')).toBe(false)
    expect(hasManualExcerptTitleSignal('一二三四')).toBe(true)
  })
})

describe('ManualExcerptAutoTitleController', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('防抖后触发；同规范化内容不重复请求', async () => {
    const requestTitle = vi.fn().mockResolvedValue({ title: 'Proposition A' })
    const onTitleApplied = vi.fn()
    const onGeneratingChange = vi.fn()
    const controller = new ManualExcerptAutoTitleController(requestTitle, {
      onGeneratingChange,
      onTitleApplied
    })

    controller.notifyBodyOrSourceChanged('hello world body', '')
    controller.notifyBodyOrSourceChanged('hello world body', '')
    expect(requestTitle).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(MANUAL_EXCERPT_TITLE_DEBOUNCE_MS)
    expect(requestTitle).toHaveBeenCalledTimes(1)

    controller.notifyBodyOrSourceChanged('  hello   world body  ', '')
    await vi.advanceTimersByTimeAsync(MANUAL_EXCERPT_TITLE_DEBOUNCE_MS)
    expect(requestTitle).toHaveBeenCalledTimes(1)

    controller.dispose()
  })

  it('过期响应丢弃：后发先至不得覆盖', async () => {
    let resolveFirst: ((value: { title: string }) => void) | null = null
    let resolveSecond: ((value: { title: string }) => void) | null = null
    const requestTitle = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<{ title: string }>(resolve => {
            resolveFirst = resolve
          })
      )
      .mockImplementationOnce(
        () =>
          new Promise<{ title: string }>(resolve => {
            resolveSecond = resolve
          })
      )
    const onTitleApplied = vi.fn()
    const controller = new ManualExcerptAutoTitleController(requestTitle, {
      onGeneratingChange: () => undefined,
      onTitleApplied
    })

    controller.notifyBodyOrSourceChanged('first long enough body', '')
    await vi.advanceTimersByTimeAsync(MANUAL_EXCERPT_TITLE_DEBOUNCE_MS)
    controller.notifyBodyOrSourceChanged('second long enough body', '')
    await vi.advanceTimersByTimeAsync(MANUAL_EXCERPT_TITLE_DEBOUNCE_MS)

    expect(requestTitle).toHaveBeenCalledTimes(2)
    resolveSecond!({ title: 'Second title' })
    await Promise.resolve()
    expect(onTitleApplied).toHaveBeenCalledWith('Second title')

    resolveFirst!({ title: 'First title late' })
    await Promise.resolve()
    expect(onTitleApplied).toHaveBeenCalledTimes(1)

    controller.dispose()
  })

  it('用户改标题后永不自动覆盖', async () => {
    const requestTitle = vi.fn().mockResolvedValue({ title: 'Should not apply' })
    const onTitleApplied = vi.fn()
    const controller = new ManualExcerptAutoTitleController(requestTitle, {
      onGeneratingChange: () => undefined,
      onTitleApplied
    })

    controller.notifyUserEditedTitle()
    controller.notifyBodyOrSourceChanged('enough content here', '')
    await vi.advanceTimersByTimeAsync(MANUAL_EXCERPT_TITLE_DEBOUNCE_MS)
    expect(requestTitle).not.toHaveBeenCalled()
    expect(onTitleApplied).not.toHaveBeenCalled()

    controller.dispose()
  })

  it('生成失败静默恢复：spinner 关、不写标题', async () => {
    const requestTitle = vi.fn().mockRejectedValue(new Error('quota_exceeded'))
    const onTitleApplied = vi.fn()
    const generatingStates: boolean[] = []
    const controller = new ManualExcerptAutoTitleController(requestTitle, {
      onGeneratingChange: value => {
        generatingStates.push(value)
      },
      onTitleApplied
    })

    controller.notifyBodyOrSourceChanged('enough content here', '')
    await vi.advanceTimersByTimeAsync(MANUAL_EXCERPT_TITLE_DEBOUNCE_MS)
    await Promise.resolve()
    await Promise.resolve()

    expect(onTitleApplied).not.toHaveBeenCalled()
    expect(generatingStates).toEqual([true, false])
    expect(controller.isGenerating()).toBe(false)

    controller.dispose()
  })

  it('清空标题后不立即重生成；内容再变才武装', async () => {
    const requestTitle = vi.fn().mockResolvedValue({ title: 'Regen' })
    const onTitleApplied = vi.fn()
    const controller = new ManualExcerptAutoTitleController(requestTitle, {
      onGeneratingChange: () => undefined,
      onTitleApplied
    })

    controller.notifyBodyOrSourceChanged('enough content here', '')
    await vi.advanceTimersByTimeAsync(MANUAL_EXCERPT_TITLE_DEBOUNCE_MS)
    await Promise.resolve()
    expect(requestTitle).toHaveBeenCalledTimes(1)

    controller.notifyTitleCleared()
    // 同内容再 notify：不触发
    controller.notifyBodyOrSourceChanged('enough content here', '')
    await vi.advanceTimersByTimeAsync(MANUAL_EXCERPT_TITLE_DEBOUNCE_MS)
    expect(requestTitle).toHaveBeenCalledTimes(1)

    controller.notifyBodyOrSourceChanged('enough content here changed', '')
    await vi.advanceTimersByTimeAsync(MANUAL_EXCERPT_TITLE_DEBOUNCE_MS)
    await Promise.resolve()
    expect(requestTitle).toHaveBeenCalledTimes(2)

    controller.dispose()
  })

  it('cancelGenerate：作废在途；晚到不写；可再次 requestGenerateNow', async () => {
    let resolvePending: ((value: { title: string }) => void) | null = null
    const requestTitle = vi
      .fn()
      .mockImplementationOnce(
        () =>
          new Promise<{ title: string }>(resolve => {
            resolvePending = resolve
          })
      )
      .mockResolvedValueOnce({ title: 'After cancel' })
    const onTitleApplied = vi.fn()
    const generatingStates: boolean[] = []
    const controller = new ManualExcerptAutoTitleController(requestTitle, {
      onGeneratingChange: value => {
        generatingStates.push(value)
      },
      onTitleApplied
    })

    controller.requestGenerateNow('enough content for cancel', '')
    expect(controller.isGenerating()).toBe(true)

    controller.cancelGenerate()
    expect(controller.isGenerating()).toBe(false)
    expect(generatingStates).toEqual([true, false])

    resolvePending!({ title: 'Late after cancel' })
    await Promise.resolve()
    expect(onTitleApplied).not.toHaveBeenCalled()

    controller.requestGenerateNow('enough content for cancel', '')
    await Promise.resolve()
    await Promise.resolve()
    expect(onTitleApplied).toHaveBeenCalledWith('After cancel')

    controller.dispose()
  })
})
