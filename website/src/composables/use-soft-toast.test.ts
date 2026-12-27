/**
 * soft toast：等待粘性；错误默认粘性不自动消失；dismissSticky / 用户 dismiss。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetSoftToastForTests, subscribeSoftToast, useSoftToast } from './use-soft-toast'

describe('useSoftToast sticky', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    resetSoftToastForTests()
  })
  afterEach(() => {
    resetSoftToastForTests()
    vi.useRealTimers()
  })

  it('等待 holdMs<=0 不自动消失；dismiss 收口', () => {
    const seen: number[][] = []
    const unsub = subscribeSoftToast(items => {
      seen.push(items.map(i => i.id))
    })
    const toast = useSoftToast()
    const id = toast.info('waiting', 0)
    expect(id).toBeGreaterThan(0)
    vi.advanceTimersByTime(60_000)
    expect(seen.at(-1)).toEqual([id])
    toast.dismiss(id)
    expect(seen.at(-1)).toEqual([])
    unsub()
  })

  it('错误默认粘性：不自动消失；用户 dismiss 才清', () => {
    let latest: { tone: string; message: string; sticky: boolean }[] = []
    const unsub = subscribeSoftToast(items => {
      latest = items.map(i => ({ tone: i.tone, message: i.message, sticky: i.sticky }))
    })
    const toast = useSoftToast()
    const id = toast.error('incomplete params')
    expect(latest).toEqual([{ tone: 'error', message: 'incomplete params', sticky: true }])
    vi.advanceTimersByTime(60_000)
    expect(latest).toHaveLength(1)
    toast.dismiss(id)
    expect(latest).toEqual([])
    unsub()
  })

  it('等待 update 转错误仍粘性；dismissSticky 仅清 error', () => {
    let latest: { tone: string; sticky: boolean }[] = []
    const unsub = subscribeSoftToast(items => {
      latest = items.map(i => ({ tone: i.tone, sticky: i.sticky }))
    })
    const toast = useSoftToast()
    const waitId = toast.info('waiting', 0)
    const errId = toast.error('stale', 0)
    expect(toast.update(waitId, 'error', 'failed', 0)).toBe(true)
    expect(latest.filter(i => i.tone === 'error' && i.sticky)).toHaveLength(2)
    toast.dismissSticky(item => item.tone === 'error')
    expect(latest).toEqual([])
    void errId
    unsub()
  })

  it('下一次操作口径：dismissSticky(error) 清粘性错误、保留等待 info', () => {
    let latest: { tone: string; sticky: boolean }[] = []
    const unsub = subscribeSoftToast(items => {
      latest = items.map(i => ({ tone: i.tone, sticky: i.sticky }))
    })
    const toast = useSoftToast()
    toast.error('connect incomplete', 0)
    const waitId = toast.info('Running bot check…', 0)
    toast.dismissSticky(item => item.tone === 'error')
    expect(latest).toEqual([{ tone: 'info', sticky: true }])
    toast.dismiss(waitId)
    unsub()
  })
})
