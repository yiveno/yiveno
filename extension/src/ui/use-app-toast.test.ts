import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  APP_TOAST_SUCCESS_HOLD_MS,
  completeAppToast,
  dismissToast,
  isAppToastDismissible,
  MAX_VISIBLE_TOASTS,
  pauseToastDismiss,
  resetAppToastStateForTests,
  resumeToastDismiss,
  showAppToast,
  useAppToast
} from '@/ui/use-app-toast'

describe('useAppToast · tips 胶囊契约', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    resetAppToastStateForTests()
  })

  afterEach(() => {
    resetAppToastStateForTests()
    vi.useRealTimers()
  })

  it('成功收口默认 1.2s 后自动消失且不可关', () => {
    const { toasts, success } = useAppToast()
    success('Copied to clipboard')

    expect(toasts.value).toHaveLength(1)
    expect(toasts.value[0]?.tone).toBe('success')
    expect(toasts.value[0]?.dismissible).toBe(false)
    expect(isAppToastDismissible('success', false)).toBe(false)

    vi.advanceTimersByTime(APP_TOAST_SUCCESS_HOLD_MS - 1)
    expect(toasts.value).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(toasts.value).toHaveLength(0)
  })

  it('空文案不展示', () => {
    const { toasts } = useAppToast()
    const id = showAppToast({ tone: 'info', message: '   ' })
    expect(id).toBe(-1)
    expect(toasts.value).toHaveLength(0)
  })

  it('手动 dismiss 会清掉定时器', () => {
    const { toasts } = useAppToast()
    const id = showAppToast({ tone: 'error', message: 'Failed' })
    dismissToast(id)
    expect(toasts.value).toHaveLength(0)

    vi.advanceTimersByTime(5000)
    expect(toasts.value).toHaveLength(0)
  })

  it('warning tone 可入队', () => {
    const { toasts, warning } = useAppToast()
    warning('Sync paused')

    expect(toasts.value).toHaveLength(1)
    expect(toasts.value[0]?.tone).toBe('warning')
    expect(toasts.value[0]?.message).toBe('Sync paused')
    expect(toasts.value[0]?.dismissible).toBe(false)
  })

  it('同时最多一条：新替旧', () => {
    const { toasts } = useAppToast()
    showAppToast({ tone: 'info', message: 'one' })
    showAppToast({ tone: 'info', message: 'two' })
    showAppToast({ tone: 'error', message: 'three' })

    expect(MAX_VISIBLE_TOASTS).toBe(1)
    expect(toasts.value).toHaveLength(1)
    expect(toasts.value[0]?.message).toBe('three')
    expect(toasts.value[0]?.tone).toBe('error')
  })

  it('error 默认粘住不自动消失且可关', () => {
    const { toasts, error } = useAppToast()
    const id = error('Could not open settings')

    expect(toasts.value).toHaveLength(1)
    expect(toasts.value[0]?.dismissible).toBe(true)
    expect(isAppToastDismissible('error', false)).toBe(true)
    vi.advanceTimersByTime(60_000)
    expect(toasts.value).toHaveLength(1)
    dismissToast(id)
    expect(toasts.value).toHaveLength(0)
  })

  it('进行中不可关、粘住；complete 转成功 1.2s 消失', () => {
    const { toasts, progress } = useAppToast()
    const id = progress('Syncing…')

    expect(toasts.value[0]?.tone).toBe('progress')
    expect(toasts.value[0]?.dismissible).toBe(false)
    expect(isAppToastDismissible('progress', false)).toBe(false)
    vi.advanceTimersByTime(10_000)
    expect(toasts.value).toHaveLength(1)

    expect(completeAppToast(id, 'Synced')).toBe(true)
    expect(toasts.value[0]?.tone).toBe('success')
    expect(toasts.value[0]?.message).toBe('Synced')
    expect(toasts.value[0]?.dismissible).toBe(false)

    vi.advanceTimersByTime(APP_TOAST_SUCCESS_HOLD_MS)
    expect(toasts.value).toHaveLength(0)
  })

  it('需决策（带 action）露出关闭钮', () => {
    const { toasts } = useAppToast()
    showAppToast({
      tone: 'success',
      message: 'Deleted',
      durationMs: 5000,
      action: { label: 'Undo', onClick: () => undefined }
    })

    expect(toasts.value[0]?.dismissible).toBe(true)
    expect(isAppToastDismissible('success', true)).toBe(true)
  })

  it('显式 durationMs 覆盖语气默认值（含 error 可限时）', () => {
    const { toasts } = useAppToast()
    showAppToast({ tone: 'error', message: 'Brief error', durationMs: 1000 })

    expect(toasts.value).toHaveLength(1)
    vi.advanceTimersByTime(999)
    expect(toasts.value).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(toasts.value).toHaveLength(0)
  })

  it('同文案同 tone 第二次调用去重并返回同一 id', () => {
    const { toasts } = useAppToast()
    const firstId = showAppToast({ tone: 'error', message: 'Import failed' })
    const secondId = showAppToast({ tone: 'error', message: 'Import failed' })

    expect(secondId).toBe(firstId)
    expect(toasts.value).toHaveLength(1)
    expect(toasts.value[0]?.id).toBe(firstId)
  })

  it('悬停期间不消失，移出后按剩余毫秒续计消失', () => {
    const { toasts } = useAppToast()
    const id = showAppToast({ tone: 'info', message: 'Hover me', durationMs: 2000 })

    vi.advanceTimersByTime(1200)
    pauseToastDismiss(id)
    vi.advanceTimersByTime(5000)
    expect(toasts.value).toHaveLength(1)

    resumeToastDismiss(id)
    vi.advanceTimersByTime(799)
    expect(toasts.value).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(toasts.value).toHaveLength(0)
  })

  it('连续 progress 更新原地改文案并保持同一 id（防高频续页重置入场动画）', () => {
    const { toasts, progress } = useAppToast()
    const id1 = progress('Loading 200/1611')
    const id2 = progress('Loading 400/1611')
    const id3 = progress('Loading 1611/1611')

    expect(id2).toBe(id1)
    expect(id3).toBe(id1)
    expect(toasts.value).toHaveLength(1)
    expect(toasts.value[0]?.id).toBe(id1)
    expect(toasts.value[0]?.message).toBe('Loading 1611/1611')
    expect(toasts.value[0]?.tone).toBe('progress')
  })
})
