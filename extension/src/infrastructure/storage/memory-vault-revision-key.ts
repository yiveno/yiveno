/**
 * Memory 金库 revision 的 storage key（无副作用 / 无 Zod）。
 * Side Panel 冷启动只监听此 key，勿从带 bump 逻辑的模块静态导入整文件。
 */

export const MEMORY_VAULT_REVISION_LOCAL_KEY = 'yiveno.memoryVaultRevision'

/**
 * Vault 改名前的 local key（读旧写新删旧）。
 * 字面值保留供迁移与 grep 例外对账；勿作新写入目标。
 */
export const LEGACY_MEMORY_REVISION_PRE_VAULT_KEY = 'yiveno.memoryLibraryRevision'
