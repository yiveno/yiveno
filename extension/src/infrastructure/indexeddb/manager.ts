/**
 * IndexedDB 唯一访问入口。
 *
 * Memory DB schema 经 `memory-db` 注册；所有本地持久化事务必须经此管理器，
 * 禁止领域/UI 直接调用原生 IndexedDB API。
 */

import { errorNameOf } from '@/core/common/error-name'
import { invokeIdbWriteFailureHook } from '@/infrastructure/indexeddb/idb-write-failure-hook'

/** open 挂起上限：升级被其它上下文阻塞时不得永久卡死 SW。 */
export const IDB_OPEN_TIMEOUT_MS = 15_000

function reportIdbFailure(storageOp: 'idb_tx' | 'idb_request' | 'idb_open', error: unknown): void {
  invokeIdbWriteFailureHook({ storageOp, errorName: errorNameOf(error) })
}

export interface IndexedDBDefinition {
  name: string
  version: number
  upgrade: (
    database: IDBDatabase,
    transaction: IDBTransaction,
    oldVersion: number,
    newVersion: number
  ) => void
}

/** 将 IndexedDB 请求转换为 Promise。 */
export function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => {
      const err = request.error ?? new Error('IndexedDB 请求失败')
      reportIdbFailure('idb_request', err)
      reject(err)
    }
  })
}

function waitForTransaction(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => {
      const err = transaction.error ?? new Error('IndexedDB 事务失败')
      reportIdbFailure('idb_tx', err)
      reject(err)
    }
    transaction.onabort = () => {
      const err = transaction.error ?? new Error('IndexedDB 事务已取消')
      reportIdbFailure('idb_tx', err)
      reject(err)
    }
  })
}

export class IndexedDBManager {
  private database: IDBDatabase | null = null
  private definition: IndexedDBDefinition | null = null
  private connectionLostHandler: (() => void) | null = null

  /** 当前是否持有可用连接。 */
  isOpen(): boolean {
    return this.database != null
  }

  /** versionchange / onclose / 异常关闭时回调（用于重置上层 initializePromise）。 */
  setConnectionLostHandler(handler: (() => void) | null): void {
    this.connectionLostHandler = handler
  }

  /** 丢掉当前连接引用并通知上层可重开（幂等）。 */
  private markConnectionLost(database: IDBDatabase): void {
    if (this.database !== database) {
      return
    }
    this.database = null
    this.definition = null
    this.connectionLostHandler?.()
  }

  /** 绑定连接丢失监听：versionchange 主动关；onclose 自愈重开。 */
  private wireConnectionLifecycle(database: IDBDatabase): void {
    // 其它上下文升版本/删库时必须关掉本连接，否则 upgrade 卡死；扩展 Reload 时尤其关键
    database.onversionchange = () => {
      database.close()
      this.markConnectionLost(database)
    }
    // 异常关闭 / 浏览器回收：清引用，允许下次 initialize 重开（P0-14）
    database.onclose = () => {
      this.markConnectionLost(database)
    }
  }

  /** 初始化数据库；同一运行时只能使用一个 schema 定义。 */
  async initialize(definition: IndexedDBDefinition): Promise<void> {
    if (this.database) {
      if (
        this.definition?.name !== definition.name ||
        this.definition.version !== definition.version
      ) {
        throw new Error('IndexedDB 已使用其他 schema 初始化')
      }
      return
    }

    this.definition = definition
    this.database = await new Promise<IDBDatabase>((resolve, reject) => {
      let settled = false
      const finish = (fn: () => void): void => {
        if (settled) {
          return
        }
        settled = true
        clearTimeout(timeoutId)
        fn()
      }

      const request = indexedDB.open(definition.name, definition.version)
      const timeoutId = setTimeout(() => {
        finish(() => {
          const err = new Error('IndexedDB 打开超时（idb_open_timeout）')
          reportIdbFailure('idb_open', err)
          // 尽量中止挂起的 open，避免后续晚到的 success 再占连接
          try {
            request.onsuccess = null
            request.onerror = null
            request.onblocked = null
            request.onupgradeneeded = null
          } catch {
            // ignore
          }
          reject(err)
        })
      }, IDB_OPEN_TIMEOUT_MS)

      request.onupgradeneeded = (event: IDBVersionChangeEvent) => {
        definition.upgrade(
          request.result,
          request.transaction!,
          event.oldVersion,
          Number(event.newVersion)
        )
      }
      request.onsuccess = () => {
        finish(() => {
          const database = request.result
          this.wireConnectionLifecycle(database)
          resolve(database)
        })
      }
      request.onerror = () => {
        finish(() => {
          const err = request.error ?? new Error('IndexedDB 初始化失败')
          reportIdbFailure('idb_open', err)
          reject(err)
        })
      }
      // 其它连接未关 → 升级阻塞；必须 fail，禁止 SW 永久等 onblocked
      request.onblocked = () => {
        finish(() => {
          const err = new Error('IndexedDB 打开被阻塞（idb_open_blocked）')
          reportIdbFailure('idb_open', err)
          reject(err)
        })
      }
    })
  }

  /**
   * 在指定表上执行事务。
   * @param durability 可选：`relaxed` 高频缓存/倒排；`strict` 核心用户写入（Chrome 83+）。
   */
  async withTransaction<T>(
    storeNames: string | string[],
    mode: IDBTransactionMode,
    action: (transaction: IDBTransaction) => Promise<T>,
    options?: IDBTransactionOptions
  ): Promise<T> {
    if (!this.database) {
      throw new Error('IndexedDB 尚未初始化')
    }

    const transaction = options
      ? this.database.transaction(storeNames, mode, options)
      : this.database.transaction(storeNames, mode)
    const completion = waitForTransaction(transaction)
    const result = await action(transaction)
    await completion
    return result
  }

  /** 关闭当前连接，主要用于测试与扩展上下文销毁。 */
  close(): void {
    this.database?.close()
    this.database = null
    this.definition = null
    this.connectionLostHandler = null
  }
}

export const indexedDBManager = new IndexedDBManager()
