/**
 * 金库碎纸编排：失败不碎、成功可即时移除（动画关）。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import { runVaultDeleteShredder } from '@/ui/delete-shredder-vault-orchestrate'

vi.mock('@/ui/interface-animation', () => ({
  interfaceAnimationEnabled: () => false
}))

describe('runVaultDeleteShredder', () => {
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
})
