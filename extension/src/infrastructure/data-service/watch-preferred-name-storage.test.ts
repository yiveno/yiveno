/**
 * 称呼信封 storage 订阅：解析 + 变更回调。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  PREFERRED_NAME_STORAGE_KEY,
  resolvePreferredNameFromStorageValue,
  watchPreferredNameStorage
} from '@/infrastructure/data-service/watch-preferred-name-storage'

describe('resolvePreferredNameFromStorageValue', () => {
  it('合法信封解出归一化称呼；损坏/缺失 → 空串', () => {
    expect(
      resolvePreferredNameFromStorageValue({
        data: { preferredName: '  亲  ' }
      })
    ).toBe('亲')
    expect(resolvePreferredNameFromStorageValue(undefined)).toBe('')
    expect(resolvePreferredNameFromStorageValue({ data: { preferredName: 1 } })).toBe('')
    expect(resolvePreferredNameFromStorageValue({ data: {} })).toBe('')
  })
})

describe('watchPreferredNameStorage', () => {
  const listeners: Array<
    (changes: Record<string, chrome.storage.StorageChange>, area: string) => void
  > = []

  afterEach(() => {
    listeners.length = 0
    vi.unstubAllGlobals()
  })

  function stubStorage(): void {
    vi.stubGlobal('chrome', {
      storage: {
        onChanged: {
          addListener: (
            fn: (changes: Record<string, chrome.storage.StorageChange>, area: string) => void
          ) => {
            listeners.push(fn)
          },
          removeListener: (
            fn: (changes: Record<string, chrome.storage.StorageChange>, area: string) => void
          ) => {
            const index = listeners.indexOf(fn)
            if (index >= 0) {
              listeners.splice(index, 1)
            }
          }
        }
      }
    })
  }

  it('preferred_name 信封写入 → 回调新称呼；删除 → 空串；非 local 忽略', () => {
    stubStorage()
    const seen: string[] = []
    const stop = watchPreferredNameStorage(name => {
      seen.push(name)
    })
    expect(listeners).toHaveLength(1)

    listeners[0]!(
      {
        [PREFERRED_NAME_STORAGE_KEY]: {
          newValue: { data: { preferredName: '亲' } }
        }
      },
      'local'
    )
    expect(seen).toEqual(['亲'])

    listeners[0]!(
      {
        [PREFERRED_NAME_STORAGE_KEY]: {
          newValue: undefined,
          oldValue: { data: { preferredName: '亲' } }
        }
      },
      'local'
    )
    expect(seen).toEqual(['亲', ''])

    listeners[0]!(
      {
        [PREFERRED_NAME_STORAGE_KEY]: {
          newValue: { data: { preferredName: '忽略' } }
        }
      },
      'session'
    )
    expect(seen).toEqual(['亲', ''])

    stop()
    expect(listeners).toHaveLength(0)
  })
})
