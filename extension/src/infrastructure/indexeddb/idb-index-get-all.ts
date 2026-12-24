/**
 * IndexedDB 索引批读适配：Chrome 141+ `getAllRecords` / 字典 `getAll`；
 * 测试引擎不支持时回退游标（勿在 IDB 事务内 `await yield`）。
 */

import { requestToPromise } from '@/infrastructure/indexeddb/manager'

/** Chrome 141+ 字典入参。 */
type IdbGetAllOptions = {
  query?: IDBValidKey | IDBKeyRange | null
  count?: number
  direction?: IDBCursorDirection
}

type IdbIndexChrome141 = IDBIndex & {
  getAllRecords?: (
    options?: IdbGetAllOptions
  ) => IDBRequest<Array<{ key: IDBValidKey; primaryKey: IDBValidKey; value: unknown }>>
}

/** 游标收集（兼容回退）。 */
async function collectViaCursor(
  index: IDBIndex,
  range: IDBKeyRange | null | undefined,
  direction: IDBCursorDirection,
  limit: number | undefined
): Promise<unknown[]> {
  const out: unknown[] = []
  await new Promise<void>((resolve, reject) => {
    const request = index.openCursor(range ?? null, direction)
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) {
        resolve()
        return
      }
      out.push(cursor.value)
      if (limit != null && out.length >= limit) {
        resolve()
        return
      }
      cursor.continue()
    }
    request.onerror = () => reject(request.error ?? new Error('IndexedDB 游标读取失败'))
  })
  return out
}

/**
 * 按方向批读索引 value（未过滤）。
 * 优先 `getAllRecords`；其次 next 向经典 `getAll`；prev 向无原生支持时游标。
 */
export async function idbIndexGetAllValues(
  index: IDBIndex,
  options: {
    query?: IDBKeyRange | IDBValidKey | null
    direction?: IDBCursorDirection
    /** 最多取多少条（过滤前）。 */
    count?: number
  } = {}
): Promise<unknown[]> {
  const direction = options.direction ?? 'next'
  const range =
    options.query === undefined || options.query === null
      ? null
      : options.query instanceof IDBKeyRange
        ? options.query
        : IDBKeyRange.only(options.query)
  const typed = index as IdbIndexChrome141

  if (typeof typed.getAllRecords === 'function') {
    const records = await requestToPromise(
      typed.getAllRecords({
        query: range,
        direction,
        ...(options.count != null ? { count: options.count } : {})
      })
    )
    return records.map(row => row.value)
  }

  // 字典 getAll（Chrome 141）；须绑定 index receiver，否则 Illegal invocation
  if (direction === 'prev' || direction === 'prevunique') {
    try {
      const getAllDict = index.getAll as unknown as (
        this: IDBIndex,
        opts: IdbGetAllOptions
      ) => IDBRequest<unknown[]>
      return await requestToPromise(
        getAllDict.call(index, {
          query: range,
          direction,
          ...(options.count != null ? { count: options.count } : {})
        })
      )
    } catch {
      return collectViaCursor(index, range, direction, options.count)
    }
  }

  try {
    return await requestToPromise(
      options.count != null ? index.getAll(range, options.count) : index.getAll(range)
    )
  } catch {
    return collectViaCursor(index, range, direction, options.count)
  }
}

/** 索引主键批读（删除前免反序列化 value）。 */
export async function idbIndexGetAllKeys(
  index: IDBIndex,
  query?: IDBKeyRange | IDBValidKey | null
): Promise<IDBValidKey[]> {
  const range =
    query === undefined || query === null
      ? undefined
      : query instanceof IDBKeyRange
        ? query
        : IDBKeyRange.only(query)
  return (await requestToPromise(index.getAllKeys(range))) as IDBValidKey[]
}
