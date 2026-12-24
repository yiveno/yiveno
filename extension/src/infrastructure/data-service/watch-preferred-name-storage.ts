/**
 * UI 侧统一订阅称呼信封变更（Settings 保存 → Side Panel 问候等同帧更新）。
 * 单一数据源 = chrome.storage.local `yiveno.data.account.preferred_name` 信封；
 * 禁止页面再维护第二份独立写缓存。
 */

import { STORAGE_KEYS } from '@yiveno/types'
import { PreferredNameSnapshotSchema } from '@/core/data-service/account-context'
import { getDataResourceCatalogEntry } from '@/core/data-service/resource-catalog'
import { normalizePreferredName } from '@/core/identity/preferred-name'

const preferredNameEntry = getDataResourceCatalogEntry('account.preferred_name')

/** 与 resource-catalog 同源；缺登记时回落注册表常量（防测试/旧包空指针）。 */
export const PREFERRED_NAME_STORAGE_KEY =
  preferredNameEntry?.storageKey ?? STORAGE_KEYS.DATA_ACCOUNT_PREFERRED_NAME

/**
 * 从 storage 信封 newValue 解称呼；损坏 / 非对象 → 空串。
 */
export function resolvePreferredNameFromStorageValue(raw: unknown): string {
  if (raw === null || raw === undefined) {
    return ''
  }
  if (typeof raw !== 'object') {
    return ''
  }
  const data = (raw as { data?: unknown }).data
  const parsed = PreferredNameSnapshotSchema.safeParse(data)
  if (!parsed.success) {
    return ''
  }
  return normalizePreferredName(parsed.data.preferredName)
}

/**
 * 监听称呼信封写入/清除。
 * @returns 取消订阅（onUnmounted 调用）
 */
export function watchPreferredNameStorage(onChange: (preferredName: string) => void): () => void {
  function handle(changes: Record<string, chrome.storage.StorageChange>, areaName: string): void {
    if (areaName !== 'local') {
      return
    }
    if (!(PREFERRED_NAME_STORAGE_KEY in changes)) {
      return
    }
    const change = changes[PREFERRED_NAME_STORAGE_KEY]
    if (!change || change.newValue === undefined) {
      onChange('')
      return
    }
    onChange(resolvePreferredNameFromStorageValue(change.newValue))
  }

  chrome.storage.onChanged.addListener(handle)
  return () => {
    chrome.storage.onChanged.removeListener(handle)
  }
}
