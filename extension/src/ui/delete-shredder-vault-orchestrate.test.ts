/**
 * 金库碎纸编排：失败不碎、成功可即时移除（动画关）；动画开时屏内等 done 再 remove。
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

  it('动画开且屏内：removeLocally 仅在 play done 后', async () => {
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
    const scrollRoot = document.createElement('div')
    Object.defineProperty(slotEl, 'getBoundingClientRect', {
      value: () => ({ top: 10, bottom: 90, left: 0, right: 100, width: 100, height: 80 })
    })
    Object.defineProperty(scrollRoot, 'getBoundingClientRect', {
      value: () => ({ top: 0, bottom: 200, left: 0, right: 100, width: 100, height: 200 })
    })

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
        getScrollRoot: () => scrollRoot,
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
