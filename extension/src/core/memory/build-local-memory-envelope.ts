/**
 * 本机 Backup JSON 信封构建（Settings / Side Panel / 登录迁移 Export 共用）。
 * formatVersion 与 parse-local-memory-export 同源；禁止页面侧手拼信封字段。
 *
 * 文件名用 envelope 而非 backup：根 .gitignore 有 `*-backup.*`。
 */

import { LOCAL_MEMORY_BACKUP_FORMAT_VERSION } from '@/core/memory/parse-local-memory-export'

/** 统一 Backup 信封（文件面；可被 parseLocalMemoryBackup 接受）。 */
export type LocalMemoryBackupEnvelope = {
  formatVersion: typeof LOCAL_MEMORY_BACKUP_FORMAT_VERSION
  exportedAt: string
  ownerId: string
  items: unknown[]
  memoryNotes: unknown[]
  memoryNotesMeta: unknown | null
  /** 多源桶导出时附带；单源省略。 */
  sourceOwnerIds?: string[]
}

/** 构建信封的入参（exportedAt 可注入以便单测稳定）。 */
export type BuildLocalMemoryBackupInput = {
  ownerId: string
  items: unknown[]
  memoryNotes?: unknown[]
  memoryNotesMeta?: unknown | null
  /** 多源时传入；长度 ≤1 不写入信封。 */
  sourceOwnerIds?: string[]
  exportedAt?: string
}

/**
 * 构建 v1 Backup 信封。
 * 页面下载路径须经此函数，禁止手写 formatVersion / ownerId 等字段。
 */
export function buildLocalMemoryBackupEnvelope(
  input: BuildLocalMemoryBackupInput
): LocalMemoryBackupEnvelope {
  const envelope: LocalMemoryBackupEnvelope = {
    formatVersion: LOCAL_MEMORY_BACKUP_FORMAT_VERSION,
    exportedAt: input.exportedAt ?? new Date().toISOString(),
    ownerId: input.ownerId,
    items: input.items,
    memoryNotes: input.memoryNotes ?? [],
    memoryNotesMeta: input.memoryNotesMeta ?? null
  }
  if (input.sourceOwnerIds != null && input.sourceOwnerIds.length > 1) {
    envelope.sourceOwnerIds = [...input.sourceOwnerIds]
  }
  return envelope
}
