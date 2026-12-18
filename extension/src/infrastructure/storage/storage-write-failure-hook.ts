/**
 * DEV 探针挂钩：chrome.storage.local 写失败（由 error-fingerprint install 注册）。
 * 禁止上报 key 名与数据内容。
 */

export type StorageWriteFailureHookInput = {
  /** 操作类型枚举 */
  storageOp: 'storage_set'
  errorName: string
}

export type StorageWriteFailureHook = (input: StorageWriteFailureHookInput) => void

let hook: StorageWriteFailureHook | null = null

export function setStorageWriteFailureHook(next: StorageWriteFailureHook | null): void {
  hook = next
}

export function invokeStorageWriteFailureHook(input: StorageWriteFailureHookInput): void {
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
