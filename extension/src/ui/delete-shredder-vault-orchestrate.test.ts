/**
 * 金库碎纸编排：
 * - 失败不碎且不 remove；
 * - 动画关即时移除；
 * - 动画开多行批删：所有在播行未完前严禁提前 removeLocally（防列表提前塌陷跳变）；
 * - 屏外（虚拟窗外 / 滚动视口外 overscan）只计数不播，待整批收尾统一移除；
 * - abort 跳过立即取消所有在播行并统一移除已成功项。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const interfaceAnimationEnabled = vi.fn(() => false)

vi.mock('@/ui/interface-animation', () => ({
  interfaceAnimationEnabled: () => interfaceAnimationEnabled()
}))

const playListRowShred = vi.fn()

vi.mock('@/ui/delete-shredder-list-play', async () => {
  const actual = await vi.importActual<typeof import('@/ui/delete-shredder-list-play')>(
    '@/ui/delete-shredder-list-play'
  )
  return {
    ...actual,
    playListRowShred: (...args: unknown[]) => playListRowShred(...args)
  }
})

import { runVaultDeleteShredder } from '@/ui/delete-shredder-vault-orchestrate'

function makeItem(id: string, isBookmark = false) {
  return {
    id,
    spec: {
      title: `Title-${id}`,
      excerpt: `Excerpt-${id}`,
      kindLabel: isBookmark ? 'Bookmark' : 'Highlight',
      domain: 'yiveno.com',
      savedAt: 'today',
      isBookmark
    }
  }
}

describe('runVaultDeleteShredder', () => {
  beforeEach(() => {
    interfaceAnimationEnabled.mockReturnValue(false)
    playListRowShred.mockReset()
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('动画关：失败行 markFailed 不 remove；成功行即时 remove', async () => {
    const removed: string[] = []
    const failed: string[] = []
    const result = await runVaultDeleteShredder([makeItem('ok-1'), makeItem('fail-1', true)], {
      deleteOne: async id => (id === 'fail-1' ? 'fail' : 'ok'),
      findRowEls: () => null,
      getScrollRoot: () => null,
      removeLocally: id => {
        removed.push(id)
      },
      markFailed: id => {
        failed.push(id)
      }
    })
    expect(result.successCount).toBe(1)
    expect(result.failCount).toBe(1)
    expect(result.failedIds).toEqual(['fail-1'])
    expect(removed).toEqual(['ok-1'])
    expect(failed).toEqual(['fail-1'])
    expect(playListRowShred).not.toHaveBeenCalled()
  })

  it('onProgress：分子=成功+失败；分母=选中数；只随完成事件单调增', async () => {
    const progress: Array<{ done: number; total: number; failCount: number }> = []
    await runVaultDeleteShredder(
      [makeItem('ok-1'), makeItem('fail-1'), makeItem('ok-2'), makeItem('fail-2')],
      {
        deleteOne: async id => (id.startsWith('fail') ? 'fail' : 'ok'),
        findRowEls: () => null,
        getScrollRoot: () => null,
        removeLocally: () => {},
        markFailed: () => {},
        onProgress: (done, total, failCount) => {
          progress.push({ done, total, failCount })
        }
      }
    )
    expect(progress).toEqual([
      { done: 1, total: 4, failCount: 0 },
      { done: 2, total: 4, failCount: 1 },
      { done: 3, total: 4, failCount: 1 },
      { done: 4, total: 4, failCount: 2 }
    ])
    for (let i = 1; i < progress.length; i++) {
      expect(progress[i]!.done).toBeGreaterThan(progress[i - 1]!.done)
      expect(progress[i]!.total).toBe(4)
    }
  })

  it('多行批删 + 屏外项：在播行未全完前不提前 removeLocally；全部 done 后统一收拢', async () => {
    interfaceAnimationEnabled.mockReturnValue(true)
    const resolvers: Array<() => void> = []
    const cancels: Array<ReturnType<typeof vi.fn>> = []
    playListRowShred.mockImplementation(() => {
      const cancel = vi.fn()
      cancels.push(cancel)
      const done = new Promise<void>(resolve => {
        resolvers.push(resolve)
      })
      return { cancel, done }
    })

    const scrollRoot = document.createElement('div')
    Object.defineProperty(scrollRoot, 'getBoundingClientRect', {
      value: () => ({ top: 0, bottom: 400, left: 0, right: 500, width: 500, height: 400 })
    })

    const mkEls = (top: number) => {
      const slotEl = document.createElement('div')
      const cardEl = document.createElement('div')
      Object.defineProperty(slotEl, 'getBoundingClientRect', {
        value: () => ({ top, bottom: top + 100, left: 0, right: 500, width: 500, height: 100 })
      })
      return { slotEl, cardEl }
    }

    const elsMap: Record<string, { slotEl: HTMLElement; cardEl: HTMLElement } | null> = {
      'in-1': mkEls(20),
      'in-2': mkEls(130),
      'overscan-out': mkEls(620), // 在 DOM 中但位于滚动视口外 → 屏外只计数
      'virtual-out': null // 虚拟窗外 → 屏外只计数
    }

    const removed: string[] = []
    const runPromise = runVaultDeleteShredder(
      [makeItem('in-1'), makeItem('in-2'), makeItem('overscan-out'), makeItem('virtual-out')],
      {
        deleteOne: async () => 'ok',
        findRowEls: id => elsMap[id] ?? null,
        getScrollRoot: () => scrollRoot,
        removeLocally: id => {
          removed.push(id)
        },
        markFailed: () => {}
      }
    )

    // 等微任务跑完 API 循环
    for (let i = 0; i < 10; i++) await Promise.resolve()

    // 仅屏内 2 行开播；屏外 2 行只计数不播，且全批未完前一行都不提前 removeLocally
    expect(playListRowShred).toHaveBeenCalledTimes(2)
    expect(removed).toEqual([])

    // 第 1 行播完但第 2 行仍在播 → 仍不能提前 removeLocally（防列表跳变）
    resolvers[0]?.()
    for (let i = 0; i < 5; i++) await Promise.resolve()
    expect(removed).toEqual([])

    // 第 2 行也播完 → 一次性统一移除全部 4 个成功项
    resolvers[1]?.()
    const result = await runPromise
    expect(result.successCount).toBe(4)
    expect(removed).toEqual(['in-1', 'in-2', 'overscan-out', 'virtual-out'])
  })

  it('跳过（abort）：立即 cancel 所有在播动画并统一移除已成功项', async () => {
    interfaceAnimationEnabled.mockReturnValue(true)
    const cancel = vi.fn()
    let resolveDone: () => void = () => {}
    playListRowShred.mockReturnValue({
      cancel: () => {
        cancel()
        resolveDone()
      },
      done: new Promise<void>(resolve => {
        resolveDone = resolve
      })
    })

    const ac = new AbortController()
    const slotEl = document.createElement('div')
    const cardEl = document.createElement('div')
    const removed: string[] = []

    const runPromise = runVaultDeleteShredder(
      [makeItem('ok-1')],
      {
        deleteOne: async () => 'ok',
        findRowEls: () => ({ slotEl, cardEl }),
        getScrollRoot: () => null,
        removeLocally: id => {
          removed.push(id)
        },
        markFailed: () => {}
      },
      ac.signal
    )

    for (let i = 0; i < 5; i++) await Promise.resolve()
    expect(playListRowShred).toHaveBeenCalledTimes(1)
    expect(removed).toEqual([])

    ac.abort()
    resolveDone()
    await runPromise
    expect(cancel).toHaveBeenCalled()
    expect(removed).toEqual(['ok-1'])
  })
})
