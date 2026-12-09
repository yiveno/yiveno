import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  dismissToast,
  pauseToastDismiss,
  resetAppToastStateForTests,
  resumeToastDismiss,
  showAppToast,
  useAppToast
} from '@/infrastructure/ui/use-app-toast'

describe('useAppToast', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    resetAppToastStateForTests()
  })

  afterEach(() => {
    resetAppToastStateForTests()
    vi.useRealTimers()
  })

  it('展示 success toast 并在默认时长后自动消失', () => {
    const { toasts, success } = useAppToast()
    success('Copied to clipboard')

    expect(toasts.value).toHaveLength(1)
    expect(toasts.value[0]?.tone).toBe('success')
    expect(toasts.value[0]?.message).toBe('Copied to clipboard')

    vi.advanceTimersByTime(3200)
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
  })

  it('最多保留 3 条可见 toast', () => {
    const { toasts } = useAppToast()
    showAppToast({ tone: 'info', message: 'one' })
    showAppToast({ tone: 'info', message: 'two' })
    showAppToast({ tone: 'info', message: 'three' })
    showAppToast({ tone: 'info', message: 'four' })

    expect(toasts.value.map(item => item.message)).toEqual(['two', 'three', 'four'])
  })

  it('error 默认 6000ms 后自动消失', () => {
    const { toasts, error } = useAppToast()
    error('Could not open settings')

    expect(toasts.value).toHaveLength(1)
    vi.advanceTimersByTime(5999)
    expect(toasts.value).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(toasts.value).toHaveLength(0)
  })

  it('success 默认 3200ms 后自动消失', () => {
    const { toasts, success } = useAppToast()
    success('Saved')

    expect(toasts.value).toHaveLength(1)
    vi.advanceTimersByTime(3199)
    expect(toasts.value).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(toasts.value).toHaveLength(0)
  })

  it('显式 durationMs 覆盖语气默认值', () => {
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

  it('同文案不同 tone 新增一条', () => {
    const { toasts } = useAppToast()
    showAppToast({ tone: 'error', message: 'Import failed' })
    showAppToast({ tone: 'warning', message: 'Import failed' })

    expect(toasts.value).toHaveLength(2)
    expect(toasts.value.map(item => item.tone)).toEqual(['error', 'warning'])
  })

  it('去重后计时重置：推进旧时长仍在、推进新时长后消失', () => {
    const { toasts } = useAppToast()
    showAppToast({ tone: 'success', message: 'Saved', durationMs: 2000 })
    vi.advanceTimersByTime(1500)
    showAppToast({ tone: 'success', message: 'Saved', durationMs: 2000 })

    vi.advanceTimersByTime(1500)
    expect(toasts.value).toHaveLength(1)

    vi.advanceTimersByTime(500)
    expect(toasts.value).toHaveLength(0)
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
})
