/**
 * 金库碎纸编排：失败不碎；动画关即时移除；有行 DOM 且动画开则等 done 再 remove（不因相交误判）。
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

describe('runVaultDeleteShredder', () => {
  beforeEach(() => {
    interfaceAnimationEnabled.mockReturnValue(false)
    playListRowShred.mockReset()
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  it('失败行 markFailed 且不 remove；成功行 remove', async () => {
    const removed: string[] = []
    const failed: string[] = []
    const result = await runVaultDeleteShredder(
      [
        {
          id: 'ok-1',
          spec: {
            title: 'A',
            excerpt: 'a',
            kindLabel: 'Highlight',
            domain: 'x',
            savedAt: '',
            isBookmark: false
          }
        },
        {
          id: 'fail-1',
          spec: {
            title: 'B',
            excerpt: 'b',
            kindLabel: 'Bookmark',
            domain: 'y',
            savedAt: '',
            isBookmark: true
          }
        }
      ],
      {
        deleteOne: async id => (id === 'fail-1' ? 'fail' : 'ok'),
        findRowEls: () => null,
        getScrollRoot: () => null,
        removeLocally: id => {
          removed.push(id)
        },
        markFailed: id => {
          failed.push(id)
        }
      }
    )
    expect(result.successCount).toBe(1)
    expect(result.failCount).toBe(1)
    expect(result.failedIds).toEqual(['fail-1'])
    expect(removed).toEqual(['ok-1'])
    expect(failed).toEqual(['fail-1'])
  })

  it('动画开且有行 DOM：即使 scrollRoot null 也 play；removeLocally 仅在 done 后', async () => {
    interfaceAnimationEnabled.mockReturnValue(true)
    let resolvePlay: () => void = () => {}
    const playDone = new Promise<void>(resolve => {
      resolvePlay = resolve
    })
    playListRowShred.mockReturnValue({
      cancel: vi.fn(),
      done: playDone
    })

    const slotEl = document.createElement('div')
    const cardEl = document.createElement('div')
    const removed: string[] = []
    const runPromise = runVaultDeleteShredder(
      [
        {
          id: 'ok-1',
          spec: {
            title: 'A',
            excerpt: 'a',
            kindLabel: 'Highlight',
            domain: 'x',
            savedAt: '',
            isBookmark: false
          }
        }
      ],
      {
        deleteOne: async () => 'ok',
        findRowEls: () => ({ slotEl, cardEl }),
        getScrollRoot: () => null,
        removeLocally: id => {
          removed.push(id)
        },
        markFailed: () => {}
      }
    )

    await Promise.resolve()
    expect(playListRowShred).toHaveBeenCalledTimes(1)
    expect(removed).toEqual([])

    resolvePlay()
    await runPromise
    expect(removed).toEqual(['ok-1'])
  })
})
