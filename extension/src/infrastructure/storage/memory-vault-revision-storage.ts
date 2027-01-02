/**
 * 本机 Memory 金库成员变更信号（chrome.storage.local）。
 * 供可见 UI（如 Side Panel 空态）经 `storage.onChanged` 重探；非全库总线。
 */

import {
  LEGACY_MEMORY_REVISION_PRE_VAULT_KEY,
  MEMORY_VAULT_REVISION_LOCAL_KEY
} from '@/infrastructure/storage/memory-vault-revision-key'

export {
  LEGACY_MEMORY_REVISION_PRE_VAULT_KEY,
  MEMORY_VAULT_REVISION_LOCAL_KEY
} from '@/infrastructure/storage/memory-vault-revision-key'

function parseRevision(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0
}

/** 若仅有旧 key：拷到新 key 并删除旧 key。 */
export async function migrateMemoryVaultRevisionKey(): Promise<void> {
  const result = await chrome.storage.local.get([
    MEMORY_VAULT_REVISION_LOCAL_KEY,
    LEGACY_MEMORY_REVISION_PRE_VAULT_KEY
  ])
  const current = result[MEMORY_VAULT_REVISION_LOCAL_KEY]
  const legacy = result[LEGACY_MEMORY_REVISION_PRE_VAULT_KEY]
  if (current !== undefined) {
    if (legacy !== undefined) {
      await chrome.storage.local.remove(LEGACY_MEMORY_REVISION_PRE_VAULT_KEY)
    }
    return
  }
  if (legacy === undefined) {
    return
  }
  const next = parseRevision(legacy)
  await chrome.storage.local.set({ [MEMORY_VAULT_REVISION_LOCAL_KEY]: next })
  await chrome.storage.local.remove(LEGACY_MEMORY_REVISION_PRE_VAULT_KEY)
}

async function readMemoryVaultRevision(): Promise<number> {
  await migrateMemoryVaultRevisionKey()
  const result = await chrome.storage.local.get(MEMORY_VAULT_REVISION_LOCAL_KEY)
  return parseRevision(result[MEMORY_VAULT_REVISION_LOCAL_KEY])
}

/** 读取当前库修订号（全选快照水位 / 执行端校验）。 */
export async function getMemoryVaultRevision(): Promise<number> {
  return readMemoryVaultRevision()
}

/** 划存 / 删除 / 清库等改变「库是否为空」后 +1，供可见壳重探。 */
export async function bumpMemoryVaultRevision(): Promise<number> {
  const next = (await readMemoryVaultRevision()) + 1
  await chrome.storage.local.set({ [MEMORY_VAULT_REVISION_LOCAL_KEY]: next })
  return next
}
