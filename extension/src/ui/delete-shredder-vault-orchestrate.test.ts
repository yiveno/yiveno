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

  it('中止（abort）：立即 cancel 所有在播动画并统一移除已成功项，回 remainingIds', async () => {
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
    const abortedResult = await runPromise
    expect(cancel).toHaveBeenCalled()
    expect(removed).toEqual(['ok-1'])
    expect(abortedResult.aborted).toBe(false)
    expect(abortedResult.remainingIds).toEqual([])
  })

  it('deleteBatch + 动画开：屏内可见行碎纸动画保留，屏外条目分块批量软删，进度按 done/total 推进，失败项可重试', async () => {
    interfaceAnimationEnabled.mockReturnValue(true)
    const resolvers: Array<() => void> = []
    playListRowShred.mockImplementation(() => {
      const cancel = vi.fn()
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
      'vis-1': mkEls(10),
      'vis-2': mkEls(120)
    }

    const batchCalls: Array<{ ids: readonly string[]; totalHint: number }> = []
    const removedBatches: Array<readonly string[]> = []
    const failed: string[] = []
    const progress: Array<{ done: number; total: number; failCount: number }> = []
    const deleteOne = vi.fn()

    const items = [
      makeItem('vis-1'),
      makeItem('vis-2'),
      makeItem('off-1'),
      makeItem('off-2'),
      makeItem('off-fail'),
      makeItem('off-3')
    ]

    const runPromise = runVaultDeleteShredder(items, {
      deleteOne,
      deleteBatch: async (ids, totalHint) => {
        batchCalls.push({ ids: [...ids], totalHint })
        return {
          deletedIds: ids.filter(id => id !== 'off-fail'),
          notFoundIds: [],
          failedIds: ids.filter(id => id === 'off-fail')
        }
      },
      batchChunkSize: 2,
      findRowEls: id => elsMap[id] ?? null,
      getScrollRoot: () => scrollRoot,
      removeLocally: () => {},
      removeLocallyBatch: ids => {
        removedBatches.push([...ids])
      },
      markFailed: id => {
        failed.push(id)
      },
      onProgress: (done, total, failCount) => {
        progress.push({ done, total, failCount })
      }
    })

    for (let i = 0; i < 10; i++) await Promise.resolve()

    // 不走逐条 deleteOne；屏内 2 条 1 批，屏外 4 条按 chunkSize=2 分 2 批
    expect(deleteOne).not.toHaveBeenCalled()
    expect(batchCalls).toEqual([
      { ids: ['vis-1', 'vis-2'], totalHint: 6 },
      { ids: ['off-1', 'off-2'], totalHint: 6 },
      { ids: ['off-fail', 'off-3'], totalHint: 6 }
    ])
    // 屏内 2 行启动碎纸动画，仪式结束前不提前 removeLocallyBatch
    expect(playListRowShred).toHaveBeenCalledTimes(2)
    expect(removedBatches).toEqual([])
    expect(failed).toEqual(['off-fail'])

    resolvers.forEach(r => r())
    const result = await runPromise

    expect(result).toEqual({
      successCount: 5,
      failCount: 1,
      failedIds: ['off-fail'],
      aborted: false,
      remainingIds: []
    })
    expect(removedBatches).toEqual([['vis-1', 'vis-2', 'off-1', 'off-2', 'off-3']])
    expect(progress[0]).toEqual({ done: 2, total: 6, failCount: 0 })
    expect(progress[1]).toEqual({ done: 4, total: 6, failCount: 0 })
    expect(progress[2]).toEqual({ done: 6, total: 6, failCount: 1 })
  })

  it('deleteBatch + abort：中途中止停止后续分块，已成功批次统一本地移除并回 remaining', async () => {
    interfaceAnimationEnabled.mockReturnValue(false)
    const ac = new AbortController()
    const batchCalls: string[][] = []
    const removedBatches: string[][] = []

    const result = await runVaultDeleteShredder(
      [makeItem('a'), makeItem('b'), makeItem('c'), makeItem('d')],
      {
        deleteOne: vi.fn(),
        deleteBatch: async ids => {
          batchCalls.push([...ids])
          // 第一批完成后中止
          ac.abort()
          return { deletedIds: [...ids], notFoundIds: [], failedIds: [] }
        },
        batchChunkSize: 2,
        findRowEls: () => null,
        getScrollRoot: () => null,
        removeLocally: () => {},
        removeLocallyBatch: ids => {
          removedBatches.push([...ids])
        },
        markFailed: () => {}
      },
      ac.signal
    )

    expect(batchCalls).toEqual([['a', 'b']])
    expect(removedBatches).toEqual([['a', 'b']])
    expect(result).toEqual({
      successCount: 2,
      failCount: 0,
      failedIds: [],
      aborted: true,
      remainingIds: ['c', 'd']
    })
  })
})
