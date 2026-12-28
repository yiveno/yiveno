/**
 * 嗅探自家本机 Backup JSON 信封（Vault 导入与 Settings 恢复对齐）。
 * 命中判定：顶层 `ownerId`（非空字符串）+ `items`（数组）。
 * `formatVersion` / `exportedAt` / `memoryNotes` 仅作旁证，不单独命中。
 */

/** 与 IMPORT_LOCAL_MEMORY payload `.max(50_000_000)` 对齐（字符数）。 */
export const LOCAL_MEMORY_BACKUP_CONTENT_MAX_CHARS = 50_000_000 as const

/**
 * 结构是否像自家导出包（未做 Zod / 版本校验）。
 * 普通 `{ items: [...] }` 无 ownerId → 不命中，走通用 JSON 条目路径。
 */
export function looksLikeLocalMemoryBackup(raw: unknown): boolean {
  if (typeof raw !== 'object' || raw == null || Array.isArray(raw)) {
    return false
  }
  const record = raw as Record<string, unknown>
  if (typeof record.ownerId !== 'string' || record.ownerId.trim().length === 0) {
    return false
  }
  if (!Array.isArray(record.items)) {
    return false
  }
  return true
}

/** 内容字符超限（与 Settings 恢复 messaging 上限对齐）。 */
export function isLocalMemoryBackupContentTooLarge(content: string): boolean {
  return content.length > LOCAL_MEMORY_BACKUP_CONTENT_MAX_CHARS
}
