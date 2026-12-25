/**
 * P0-14：IndexedDB open 超时 / onblocked / onclose 自愈。
 * 不 mock IndexedDBManager 被测层；用 fake-indexeddb + 可控 open stub。
 */

import 'fake-indexeddb/auto'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { IndexedDBManager } from '@/infrastructure/indexeddb/manager'

describe('IndexedDBManager · P0-14 open heal', () => {
  let manager: IndexedDBManager

  beforeEach(() => {
    manager = new IndexedDBManager()
  })

  afterEach(() => {
    manager.close()
    vi.useRealTimers()
  })

  it('open 超时 → reject，不永久挂起', async () => {
    vi.useFakeTimers()
    const openSpy = vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      // 永不触发 success/error/blocked → 靠超时收口
      return {
        result: undefined,
        error: null,
        readyState: 'pending',
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
        onblocked: null,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false
      } as unknown as IDBOpenDBRequest
    })

    const pending = manager.initialize({
      name: 'YivenoP014TimeoutDB',
      version: 1,
      upgrade: () => undefined
    })
    const rejection = expect(pending).rejects.toThrow(/IndexedDB 打开超时|idb_open_timeout/)
    await vi.advanceTimersByTimeAsync(15_000)
    await rejection
    openSpy.mockRestore()
  })

  it('onblocked → reject，升级阻塞不永久死锁', async () => {
    const openSpy = vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      const request = {
        result: undefined,
        error: null,
        readyState: 'pending',
        onsuccess: null as ((this: IDBOpenDBRequest, ev: Event) => void) | null,
        onerror: null as ((this: IDBOpenDBRequest, ev: Event) => void) | null,
        onupgradeneeded: null,
        onblocked: null as ((this: IDBOpenDBRequest, ev: Event) => void) | null,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
        dispatchEvent: () => false
      }
      voidPromiseThen(() => {
        request.onblocked?.call(request as unknown as IDBOpenDBRequest, new Event('blocked'))
      })
      return request as unknown as IDBOpenDBRequest
    })

    await expect(
      manager.initialize({
        name: 'YivenoP014BlockedDB',
        version: 1,
        upgrade: () => undefined
      })
    ).rejects.toThrow(/IndexedDB 打开被阻塞|idb_open_blocked/)
    openSpy.mockRestore()
  })

  it('连接 onclose → 清连接并触发 connectionLost，可再 initialize', async () => {
    await manager.initialize({
      name: 'YivenoP014CloseHealDB',
      version: 1,
      upgrade: () => undefined
    })
    expect(manager.isOpen()).toBe(true)

    let lost = 0
    manager.setConnectionLostHandler(() => {
      lost += 1
    })

    const db = (manager as unknown as { database: IDBDatabase | null }).database
    expect(db).not.toBeNull()
    // fake-indexeddb 拒 dispatch close；直接触发已绑定的 onclose（被测接线）
    const onclose = db!.onclose
    expect(onclose).toEqual(expect.any(Function))
    onclose!.call(db!, new Event('close'))

    expect(manager.isOpen()).toBe(false)
    expect(lost).toBe(1)

    await manager.initialize({
      name: 'YivenoP014CloseHealDB',
      version: 1,
      upgrade: () => undefined
    })
    expect(manager.isOpen()).toBe(true)
  })
})

function voidPromiseThen(fn: () => void): void {
  Promise.resolve().then(fn)
}
