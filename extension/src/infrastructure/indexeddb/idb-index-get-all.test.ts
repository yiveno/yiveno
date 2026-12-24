/**
 * idbIndexGetAllValues：字典 getAll 须绑定 index receiver，否则 Illegal invocation。
 */

import { describe, expect, it, vi } from 'vitest'

import { idbIndexGetAllValues } from '@/infrastructure/indexeddb/idb-index-get-all'

function makeIndexStub(options: { directionSeen: string[] }): IDBIndex {
  const values = [{ id: 1 }, { id: 2 }]
  const getAll = function getAll(this: unknown, arg?: unknown): IDBRequest<unknown[]> {
    // 脱离 index 调用时 this 非 stub → 模拟宿主 Illegal invocation
    if (this !== index) {
      throw new TypeError('Illegal invocation')
    }
    if (arg && typeof arg === 'object' && 'direction' in arg) {
      options.directionSeen.push(String((arg as { direction: string }).direction))
    }
    const request = {
      result: values,
      error: null as DOMException | null,
      onsuccess: null as ((ev: Event) => void) | null,
      onerror: null as ((ev: Event) => void) | null
    }
    queueMicrotask(() => {
      request.onsuccess?.(new Event('success'))
    })
    return request as unknown as IDBRequest<unknown[]>
  }

  const index = {
    getAll,
    // 字典 getAll 成功时不应回落游标；若落到此说明 receiver 未绑定
    openCursor: vi.fn(() => {
      throw new Error('unexpected_cursor_fallback')
    }),
    getAllKeys: vi.fn()
  } as unknown as IDBIndex

  return index
}

describe('idbIndexGetAllValues receiver', () => {
  it('direction=prev 绑定 index 调用 getAll，不抛 Illegal invocation', async () => {
    const directionSeen: string[] = []
    const index = makeIndexStub({ directionSeen })
    const rows = await idbIndexGetAllValues(index, { direction: 'prev', count: 2 })
    expect(rows).toEqual([{ id: 1 }, { id: 2 }])
    expect(directionSeen).toEqual(['prev'])
    expect(index.openCursor).not.toHaveBeenCalled()
  })

  it('direction=prevunique 绑定 index 调用 getAll，不抛 Illegal invocation', async () => {
    const directionSeen: string[] = []
    const index = makeIndexStub({ directionSeen })
    const rows = await idbIndexGetAllValues(index, { direction: 'prevunique' })
    expect(rows).toEqual([{ id: 1 }, { id: 2 }])
    expect(directionSeen).toEqual(['prevunique'])
    expect(index.openCursor).not.toHaveBeenCalled()
  })
})
