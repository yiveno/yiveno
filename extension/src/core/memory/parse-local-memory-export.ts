/**
 * 本地 Backup JSON 解析（Settings「数据与隐私」恢复）。
 * 文件信封版本 ≠ L3 meta.schemaVersion。
 * v2：可选 preferences / portraitFacts / portraitTombstones / portraitDenialEvidence / behaviorDomainSummaries。
 */

import { z } from 'zod'

import type { LocalMemoryImportErrorCode } from '@/core/memory/local-memory-import-error'

/** Backup 文件信封 formatVersion（与 build-local-memory-envelope 共用）。当前最高 = 2。 */
export const LOCAL_MEMORY_BACKUP_FORMAT_VERSION = 2 as const

export class LocalMemoryBackupParseError extends Error {
  readonly errorCode: LocalMemoryImportErrorCode

  constructor(errorCode: LocalMemoryImportErrorCode, message?: string) {
    super(message ?? errorCode)
    this.name = 'LocalMemoryBackupParseError'
    this.errorCode = errorCode
  }
}

const behaviorDomainSummarySchema = z.object({
  domain: z.string().min(1),
  visitCount: z.number().int().nonnegative(),
  lastVisitTime: z.number().int().nonnegative()
})

const localMemoryBackupEnvelopeSchema = z.object({
  formatVersion: z.number().int().optional(),
  exportedAt: z.string().optional(),
  ownerId: z.string().min(1),
  items: z.array(z.unknown()),
  memoryNotes: z.array(z.unknown()).optional(),
  memoryNotesMeta: z.unknown().optional(),
  /** 多源桶导出附带；解析时忽略，仅校验不挡。 */
  sourceOwnerIds: z.array(z.string().min(1)).optional(),
  /** v2：亲写偏好段 */
  preferences: z.array(z.unknown()).optional(),
  /** v2：书签附注 annotation（存活行） */
  bookmarkNoteAnnotations: z.array(z.unknown()).optional(),
  /** v2：附注时间轴节点（含墓碑） */
  noteEntries: z.array(z.unknown()).optional(),
  /** v2：画像事实（含 state / sources） */
  portraitFacts: z.array(z.unknown()).optional(),
  /** v2：画像了解墓碑 */
  portraitTombstones: z.array(z.unknown()).optional(),
  /** v2：亲写否定证据（回导入校验；正文由 preferences 承载） */
  portraitDenialEvidence: z.array(z.unknown()).optional(),
  /** v2：可选行为域名汇总（不含完整 URL） */
  behaviorDomainSummaries: z.array(behaviorDomainSummarySchema).optional()
})

export type ParsedBehaviorDomainSummary = z.infer<typeof behaviorDomainSummarySchema>

export type ParsedLocalMemoryBackup = {
  /** 归一后的可读版本：缺省/1 → 1；合法 2 → 2 */
  formatVersion: 1 | 2
  ownerId: string
  items: unknown[]
  memoryNotes: unknown[]
  memoryNotesMeta: unknown | null
  preferences: unknown[]
  bookmarkNoteAnnotations: unknown[]
  noteEntries: unknown[]
  portraitFacts: unknown[]
  portraitTombstones: unknown[]
  /** v2：亲写否定证据清单（与亲写正文对照；无独立 IDB 表） */
  portraitDenialEvidence: unknown[]
  behaviorDomainSummaries: ParsedBehaviorDomainSummary[]
}

/**
 * 解析 Backup 文件内容。
 * - 缺 formatVersion → 按 v1 接受（历史文件）
 * - formatVersion 1 或 2 → 接受
 * - formatVersion > 2 → UNSUPPORTED_VERSION
 * - formatVersion < 1 或非整数 → INVALID_FORMAT
 */
export function parseLocalMemoryBackup(content: string): ParsedLocalMemoryBackup {
  let raw: unknown
  try {
    raw = JSON.parse(content) as unknown
  } catch {
    throw new LocalMemoryBackupParseError('LOCAL_IMPORT_INVALID_FORMAT')
  }

  const parsed = localMemoryBackupEnvelopeSchema.safeParse(raw)
  if (!parsed.success) {
    throw new LocalMemoryBackupParseError('LOCAL_IMPORT_INVALID_FORMAT')
  }

  const {
    formatVersion,
    ownerId,
    items,
    memoryNotes,
    memoryNotesMeta,
    preferences,
    bookmarkNoteAnnotations,
    noteEntries,
    portraitFacts,
    portraitTombstones,
    portraitDenialEvidence,
    behaviorDomainSummaries
  } = parsed.data

  let normalizedVersion: 1 | 2 = 1
  if (formatVersion === undefined) {
    normalizedVersion = 1
  } else if (!Number.isInteger(formatVersion) || formatVersion < 1) {
    throw new LocalMemoryBackupParseError('LOCAL_IMPORT_INVALID_FORMAT')
  } else if (formatVersion > LOCAL_MEMORY_BACKUP_FORMAT_VERSION) {
    throw new LocalMemoryBackupParseError('LOCAL_IMPORT_UNSUPPORTED_VERSION')
  } else if (formatVersion === 2) {
    normalizedVersion = 2
  } else {
    normalizedVersion = 1
  }

  if (memoryNotesMeta !== undefined && memoryNotesMeta !== null) {
    if (typeof memoryNotesMeta !== 'object' || Array.isArray(memoryNotesMeta)) {
      throw new LocalMemoryBackupParseError('LOCAL_IMPORT_INVALID_FORMAT')
    }
  }

  return {
    formatVersion: normalizedVersion,
    ownerId,
    items,
    memoryNotes: memoryNotes ?? [],
    memoryNotesMeta: memoryNotesMeta === undefined ? null : memoryNotesMeta,
    preferences: preferences ?? [],
    bookmarkNoteAnnotations: bookmarkNoteAnnotations ?? [],
    noteEntries: noteEntries ?? [],
    portraitFacts: portraitFacts ?? [],
    portraitTombstones: portraitTombstones ?? [],
    portraitDenialEvidence: portraitDenialEvidence ?? [],
    behaviorDomainSummaries: behaviorDomainSummaries ?? []
  }
}
