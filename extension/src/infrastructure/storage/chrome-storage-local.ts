/**
 * chrome.storage.local 读写辅助。
 * 不用 `import type { z } from 'zod'`——Rolldown 仍会把 Zod 打进引用方首帧。
 */

import { logger } from '@/infrastructure/logging/logger'
import { invokeStorageWriteFailureHook } from '@/infrastructure/storage/storage-write-failure-hook'

/** 与 Zod safeParse 结果结构兼容（调用方传入 schema，本文件不依赖 zod 运行时）。 */
type SafeParseSuccess<T> = { success: true; data: T }
type SafeParseFailure = { success: false; error: { issues: unknown[] } }
type SafeParseResult<T> = SafeParseSuccess<T> | SafeParseFailure

/** 最小 schema 面：只要有 safeParse 即可。 */
export type ChromeStorageSchema<T> = {
  safeParse: (data: unknown) => SafeParseResult<T>
}

/**
 * 读取 chrome.storage.local 中的 JSON 值并用 schema 校验。
 * 键不存在或校验失败时返回 null。
 */
export async function readChromeStorageLocal<T>(
  key: string,
  schema: ChromeStorageSchema<T>
): Promise<T | null> {
  const result = await chrome.storage.local.get(key)
  const raw = result[key]
  if (raw === undefined) {
    return null
  }

  const parsed = schema.safeParse(raw)
  if (!parsed.success) {
    logger.warn('ChromeStorageLocal', '存储数据校验失败，忽略损坏项', {
      key,
      issues: parsed.error.issues
    })
    return null
  }

  return parsed.data
}

function reportStorageSetFailure(error: unknown): void {
  const errorName =
    error instanceof Error && error.name.trim()
      ? error.name.trim()
      : error && typeof error === 'object' && typeof (error as { name?: unknown }).name === 'string'
        ? String((error as { name: string }).name)
        : 'Error'
  invokeStorageWriteFailureHook({ storageOp: 'storage_set', errorName })
}

/** 写入 chrome.storage.local。 */
export async function writeChromeStorageLocal<T extends Record<string, unknown>>(
  key: string,
  value: T
): Promise<void> {
  try {
    await chrome.storage.local.set({ [key]: value })
  } catch (error) {
    reportStorageSetFailure(error)
    throw error
  }
}

/**
 * 同批写入多个 chrome.storage.local 键（单次 `set`，避免键间可见窗口）。
 */
export async function writeChromeStorageLocalEntries(
  entries: Record<string, Record<string, unknown>>
): Promise<void> {
  try {
    await chrome.storage.local.set(entries)
  } catch (error) {
    reportStorageSetFailure(error)
    throw error
  }
}

/** 删除 chrome.storage.local 中的键。 */
export async function removeChromeStorageLocal(key: string | string[]): Promise<void> {
  await chrome.storage.local.remove(key)
}
