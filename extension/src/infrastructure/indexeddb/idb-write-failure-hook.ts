/**
 * DEV 探针挂钩：IndexedDB 写/事务失败（由 error-fingerprint install 注册）。
 * 禁止上报 key / 库内数据内容。
 */

export type IdbWriteFailureHookInput = {
  /** 操作类型枚举 */
  storageOp: 'idb_tx' | 'idb_request' | 'idb_open'
  errorName: string
}

export type IdbWriteFailureHook = (input: IdbWriteFailureHookInput) => void

let hook: IdbWriteFailureHook | null = null

export function setIdbWriteFailureHook(next: IdbWriteFailureHook | null): void {
  hook = next
}

export function invokeIdbWriteFailureHook(input: IdbWriteFailureHookInput): void {
  if (!import.meta.env.DEV) {
    return
  }
  if (!hook) {
    return
  }
  try {
    hook(input)
  } catch {
    // 吞掉
  }
}
