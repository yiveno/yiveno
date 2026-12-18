/**
 * 本机 Backup JSON 信封构建（Settings / Side Panel / 登录迁移 Export 共用）。
 * formatVersion 与 parse-local-memory-export 同源；禁止页面侧手拼信封字段。
 *
 * 文件名用 envelope 而非 backup：根 .gitignore 有 `*-backup.*`。
 * v2：可选 preferences / portraitFacts / portraitTombstones / portraitDenialEvidence / behaviorDomainSummaries。
 */

import { LOCAL_MEMORY_BACKUP_FORMAT_VERSION } from '@/core/memory/parse-local-memory-export'

/** 行为域名汇总（导出可选；不含完整 URL）。 */
export type BehaviorDomainSummaryExport = {
  domain: string
  visitCount: number
  lastVisitTime: number
}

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
  /** v2：亲写偏好 */
  preferences?: unknown[]
  /** v2：书签附注 annotation（仅存活行；墓碑不当存活附注） */
  bookmarkNoteAnnotations?: unknown[]
  /** v2：附注时间轴节点（含墓碑语义） */
  noteEntries?: unknown[]
  /** v2：画像事实 */
  portraitFacts?: unknown[]
  /** v2：画像了解墓碑（删除抑制；恢复须回导入） */
  portraitTombstones?: unknown[]
  /** v2：亲写否定证据（不建正向芯片） */
  portraitDenialEvidence?: unknown[]
  /** v2：行为域名汇总 */
  behaviorDomainSummaries?: BehaviorDomainSummaryExport[]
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
  preferences?: unknown[]
  bookmarkNoteAnnotations?: unknown[]
  noteEntries?: unknown[]
  portraitFacts?: unknown[]
  portraitTombstones?: unknown[]
  portraitDenialEvidence?: unknown[]
  behaviorDomainSummaries?: BehaviorDomainSummaryExport[]
}

/**
 * 构建 v2 Backup 信封。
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
  if (input.preferences != null) {
    envelope.preferences = [...input.preferences]
  }
  if (input.bookmarkNoteAnnotations != null) {
    envelope.bookmarkNoteAnnotations = [...input.bookmarkNoteAnnotations]
  }
  if (input.noteEntries != null) {
    envelope.noteEntries = [...input.noteEntries]
  }
  if (input.portraitFacts != null) {
    envelope.portraitFacts = [...input.portraitFacts]
  }
  if (input.portraitTombstones != null) {
    envelope.portraitTombstones = [...input.portraitTombstones]
  }
  if (input.portraitDenialEvidence != null) {
    envelope.portraitDenialEvidence = [...input.portraitDenialEvidence]
  }
  if (input.behaviorDomainSummaries != null) {
    envelope.behaviorDomainSummaries = [...input.behaviorDomainSummaries]
  }
  return envelope
}
