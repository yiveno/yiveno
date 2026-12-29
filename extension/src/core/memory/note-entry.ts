/**
 * 附注时间轴节点（NoteEntry · ADR-034）。
 * 真相源 = note_entries；clues.note / BookmarkNoteAnnotation 仅为兼容投影。
 */

import { z } from 'zod'
import {
  BOOKMARK_NOTE_ASSET_NOTE_MAX,
  BOOKMARK_NOTE_CLIENT_MAX,
  EXCERPT_NOTE_CLIENT_MAX
} from '@/core/memory/bookmark-note-annotation'
import { sha256HexOfString } from '@/core/excerpt-format/sha256-hex'

/** 摘录节点新写上限（与既有 clues.note 摘录口径对齐）。 */
export const NOTE_ENTRY_EXCERPT_CLIENT_MAX = EXCERPT_NOTE_CLIENT_MAX

/** 书签节点新写上限（与既有书签 annotation 新写口径对齐）。 */
export const NOTE_ENTRY_BOOKMARK_CLIENT_MAX = BOOKMARK_NOTE_CLIENT_MAX

/**
 * 云端 / 存量原样同步上限（与书签 asset 20000 对齐）。
 * 存量超 CLIENT_MAX 可原样迁移与同步；新写仍按 CLIENT_MAX。
 */
export const NOTE_ENTRY_ASSET_BODY_MAX = BOOKMARK_NOTE_ASSET_NOTE_MAX

/** url / urlKey 防滥用上限。 */
export const NOTE_ENTRY_URL_MAX = 4096 as const

/** Worker / Postgres 节点 id 上限（与 sync-asset schema 对齐）。 */
export const NOTE_ENTRY_ID_MAX = 512 as const

/** 确定性迁移 / 合成 id 前缀（短；后接 SHA-256 hex）。 */
export const NOTE_ENTRY_ID_PREFIX_LEGACY_EXCERPT = 'nle_' as const
export const NOTE_ENTRY_ID_PREFIX_LEGACY_BOOKMARK = 'nlb_' as const
export const NOTE_ENTRY_ID_PREFIX_LEGACY_SYNTH = 'nls_' as const

/** 锚点种类：摘录按条目 id；书签按规范化 URL。 */
export const NOTE_ENTRY_ANCHOR_KINDS = [
  'memory_item', // 摘录 MemoryItem.id
  'bookmark_url' // 规范化 urlKey
] as const

export type NoteEntryAnchorKind = (typeof NOTE_ENTRY_ANCHOR_KINDS)[number]

/** 节点来源（审计 / 迁移幂等 / 禁止伪造精确时间）。 */
export const NOTE_ENTRY_ORIGINS = [
  'user_capture', // 捕获入口写入
  'user_detail', // 详情时间轴增删改
  'legacy_excerpt_migration', // 存量 clues.note → 节点
  'legacy_bookmark_migration', // 存量 bookmark annotation → 节点
  'legacy_client_synth', // 旧客户端改投影合成新节点
  'sync' // 云端 pull 落盘
] as const

export type NoteEntryOrigin = (typeof NOTE_ENTRY_ORIGINS)[number]

const aliveBodySchema = z.string().min(1).max(NOTE_ENTRY_ASSET_BODY_MAX)
const tombstoneBodySchema = z.null()

export const NoteEntrySchema = z
  .object({
    /**
     * 本机可读历史 NUL 拼接 id；上云前须 remap 为定长哈希（≤ NOTE_ENTRY_ID_MAX、无 NUL）。
     * Worker wire 另有 max(512)。
     */
    id: z.string().min(1),
    ownerId: z.string().uuid(),
    anchorKind: z.enum(NOTE_ENTRY_ANCHOR_KINDS),
    /** memory_item 必填；bookmark_url 禁止 */
    memoryItemId: z.string().uuid().nullable(),
    /** bookmark_url 必填；memory_item 禁止 */
    urlKey: z.string().min(1).max(NOTE_ENTRY_URL_MAX).nullable(),
    /** bookmark_url 必填；memory_item 禁止 */
    url: z.string().min(1).max(NOTE_ENTRY_URL_MAX).nullable(),
    /** 存活非空；墓碑 null */
    body: z.union([aliveBodySchema, tombstoneBodySchema]),
    createdAt: z.string().datetime(),
    updatedAt: z.string().datetime(),
    deletedAt: z.string().datetime().nullable(),
    origin: z.enum(NOTE_ENTRY_ORIGINS),
    /**
     * 本机待推标记：存量回填落盘后、尚未确认上云前为 true。
     * 不进 wire、不参与 LWW。
     */
    backfillPendingPush: z.boolean().optional()
  })
  .superRefine((row, ctx) => {
    if (row.anchorKind === 'memory_item') {
      if (row.memoryItemId == null) {
        ctx.addIssue({
          code: 'custom',
          message: 'note_entry_memory_item_id_required',
          path: ['memoryItemId']
        })
      }
      if (row.urlKey != null || row.url != null) {
        ctx.addIssue({
          code: 'custom',
          message: 'note_entry_memory_item_must_not_have_url',
          path: ['urlKey']
        })
      }
    } else {
      if (row.urlKey == null || row.url == null) {
        ctx.addIssue({
          code: 'custom',
          message: 'note_entry_bookmark_url_required',
          path: ['urlKey']
        })
      }
      if (row.memoryItemId != null) {
        ctx.addIssue({
          code: 'custom',
          message: 'note_entry_bookmark_must_not_have_memory_item_id',
          path: ['memoryItemId']
        })
      }
    }

    const isTombstone = row.deletedAt != null
    if (isTombstone) {
      if (row.body !== null) {
        ctx.addIssue({
          code: 'custom',
          message: 'note_entry_tombstone_body_must_be_null',
          path: ['body']
        })
      }
    } else if (row.body === null) {
      ctx.addIssue({
        code: 'custom',
        message: 'note_entry_alive_body_required',
        path: ['body']
      })
    }
  })

export type NoteEntry = z.infer<typeof NoteEntrySchema>

/** 是否为墓碑行。 */
export function isNoteEntryTombstone(row: NoteEntry): boolean {
  return row.deletedAt != null
}

/** 存活节点（body 非空且无 deletedAt）。 */
export function isNoteEntryAlive(row: NoteEntry): row is NoteEntry & { body: string } {
  return row.deletedAt == null && typeof row.body === 'string' && row.body.trim().length > 0
}

/**
 * 无歧义哈希材料：JSON 数组序列化（字段边界清晰；正文 / urlKey 可含任意 Unicode / NUL）。
 * 输出绝不嵌入 ownerId / urlKey / 正文原文。
 */
async function hashPrefixedNoteEntryId(prefix: string, parts: readonly string[]): Promise<string> {
  const hex = await sha256HexOfString(JSON.stringify(parts))
  const id = `${prefix}${hex}`
  if (id.length > NOTE_ENTRY_ID_MAX || id.includes('\0')) {
    throw new Error('note_entry_id_hash_overflow')
  }
  return id
}

/**
 * 存量摘录 clues.note → 节点的确定性 id（`nle_` + SHA-256 hex）。
 * 同 owner + 同 memoryItemId 多设备重复迁移只得同一节点。
 */
export async function buildLegacyExcerptNoteEntryId(
  ownerId: string,
  memoryItemId: string
): Promise<string> {
  return hashPrefixedNoteEntryId(NOTE_ENTRY_ID_PREFIX_LEGACY_EXCERPT, [
    'ne_legacy_excerpt',
    ownerId,
    memoryItemId
  ])
}

/**
 * 存量书签 annotation → 节点的确定性 id（`nlb_` + SHA-256 hex）。
 * 同 owner + 同 urlKey 多设备重复迁移只得同一节点。
 */
export async function buildLegacyBookmarkNoteEntryId(
  ownerId: string,
  urlKey: string
): Promise<string> {
  return hashPrefixedNoteEntryId(NOTE_ENTRY_ID_PREFIX_LEGACY_BOOKMARK, [
    'ne_legacy_bookmark',
    ownerId,
    urlKey
  ])
}

/**
 * 旧客户端改投影合成节点的确定性 id（`nls_` + SHA-256 hex）。
 * 含 legacyUpdatedAt + body 防同秒同文重复合成；删除后不复活靠墓碑 LWW。
 */
export async function buildLegacyClientSynthNoteEntryId(input: {
  ownerId: string
  anchorKind: NoteEntryAnchorKind
  anchorKey: string
  legacyUpdatedAt: string
  body: string
}): Promise<string> {
  return hashPrefixedNoteEntryId(NOTE_ENTRY_ID_PREFIX_LEGACY_SYNTH, [
    'ne_legacy_synth',
    input.ownerId,
    input.anchorKind,
    input.anchorKey,
    input.legacyUpdatedAt,
    input.body
  ])
}

/** 含 NUL 或超长 → 不可上云，须 remap。 */
export function isCloudUnsafeNoteEntryId(id: string): boolean {
  return id.includes('\0') || id.length > NOTE_ENTRY_ID_MAX
}

/** 旧版 NUL 分隔确定性 id（升级前本机可能已写入）。 */
export function isNulSeparatedLegacyNoteEntryId(id: string): boolean {
  return (
    id.includes('\0ne_legacy_excerpt\0') ||
    id.includes('\0ne_legacy_bookmark\0') ||
    id.includes('\0ne_legacy_synth\0')
  )
}

/**
 * 解析旧 NUL 分隔 id；synth 正文可含 NUL（尾部再拼回）。
 * 解析失败返回 null（调用方改用行字段重算）。
 */
export function parseNulSeparatedLegacyNoteEntryId(id: string):
  | { kind: 'excerpt'; ownerId: string; memoryItemId: string }
  | { kind: 'bookmark'; ownerId: string; urlKey: string }
  | {
      kind: 'synth'
      ownerId: string
      anchorKind: NoteEntryAnchorKind
      anchorKey: string
      legacyUpdatedAt: string
      body: string
    }
  | null {
  if (!id.includes('\0')) return null
  const parts = id.split('\0')
  if (parts.length < 3) return null
  const ownerId = parts[0] ?? ''
  const tag = parts[1] ?? ''
  if (tag === 'ne_legacy_excerpt' && parts.length === 3 && parts[2]) {
    return { kind: 'excerpt', ownerId, memoryItemId: parts[2] }
  }
  if (tag === 'ne_legacy_bookmark' && parts.length === 3 && parts[2]) {
    return { kind: 'bookmark', ownerId, urlKey: parts[2] }
  }
  if (tag === 'ne_legacy_synth' && parts.length >= 6) {
    const anchorKind = parts[2]
    const anchorKey = parts[3] ?? ''
    const legacyUpdatedAt = parts[4] ?? ''
    const body = parts.slice(5).join('\0')
    if (anchorKind !== 'memory_item' && anchorKind !== 'bookmark_url') return null
    return {
      kind: 'synth',
      ownerId,
      anchorKind,
      anchorKey,
      legacyUpdatedAt,
      body
    }
  }
  return null
}

/**
 * 为不可上云的旧行计算新确定性 id（优先 origin + 行字段；回退解析旧 id）。
 */
export async function resolveRemappedNoteEntryId(row: {
  id: string
  ownerId: string
  anchorKind: NoteEntryAnchorKind
  memoryItemId: string | null
  urlKey: string | null
  body: string | null
  createdAt: string
  origin: NoteEntryOrigin
}): Promise<string> {
  if (row.origin === 'legacy_excerpt_migration' && row.memoryItemId) {
    return buildLegacyExcerptNoteEntryId(row.ownerId, row.memoryItemId)
  }
  if (row.origin === 'legacy_bookmark_migration' && row.urlKey) {
    return buildLegacyBookmarkNoteEntryId(row.ownerId, row.urlKey)
  }
  if (row.origin === 'legacy_client_synth') {
    const anchorKey =
      row.anchorKind === 'memory_item' ? (row.memoryItemId ?? '') : (row.urlKey ?? '')
    return buildLegacyClientSynthNoteEntryId({
      ownerId: row.ownerId,
      anchorKind: row.anchorKind,
      anchorKey,
      // 合成写入时 createdAt = legacyUpdatedAt
      legacyUpdatedAt: row.createdAt,
      body: row.body ?? ''
    })
  }

  const parsed = parseNulSeparatedLegacyNoteEntryId(row.id)
  if (parsed?.kind === 'excerpt') {
    return buildLegacyExcerptNoteEntryId(row.ownerId, parsed.memoryItemId)
  }
  if (parsed?.kind === 'bookmark') {
    return buildLegacyBookmarkNoteEntryId(row.ownerId, parsed.urlKey)
  }
  if (parsed?.kind === 'synth') {
    return buildLegacyClientSynthNoteEntryId({
      ownerId: row.ownerId,
      anchorKind: parsed.anchorKind,
      anchorKey: parsed.anchorKey,
      legacyUpdatedAt: parsed.legacyUpdatedAt,
      body: parsed.body
    })
  }

  // 非确定性但仍不可上云：对旧 id 做一次稳定哈希，避免 push 永久失败
  return hashPrefixedNoteEntryId('nlx_', ['ne_cloud_unsafe_remap', row.ownerId, row.id])
}

/** 新写超限错误。 */
export type NoteEntryLimitErrorCode = 'NOTE_ENTRY_TOO_LONG'

export class NoteEntryLimitError extends Error {
  readonly errorCode: NoteEntryLimitErrorCode = 'NOTE_ENTRY_TOO_LONG'

  constructor(message?: string) {
    super(message ?? 'NOTE_ENTRY_TOO_LONG')
    this.name = 'NoteEntryLimitError'
  }
}

/**
 * LWW：updatedAt 严格较新胜；相等时 remote 胜（调用方把 remote 放 second）。
 * 结果确定且幂等。
 */
export function pickNoteEntryLwwWinner<T extends { updatedAt: string }>(
  local: T,
  remote: T
): { winner: T; localWins: boolean } {
  if (local.updatedAt > remote.updatedAt) {
    return { winner: local, localWins: true }
  }
  return { winner: remote, localWins: false }
}

/**
 * 时间轴展示序：createdAt 倒序；相同则 id 稳定次序（字典序倒序，与常见 UUID 时间无关但仍稳定）。
 */
export function compareNoteEntriesByCreatedAtDesc(a: NoteEntry, b: NoteEntry): number {
  if (a.createdAt !== b.createdAt) {
    return a.createdAt < b.createdAt ? 1 : -1
  }
  if (a.id === b.id) return 0
  return a.id < b.id ? 1 : -1
}

/** 列表卡批注摘要：最新一条存活原话 + 存活总数（不派生标题）。 */
export interface MemoryItemNoteSummary {
  latestBody: string
  count: number
}

/** 取锚点最近一条存活节点（展示序第一条）。 */
export function pickLatestAliveNoteEntry(entries: readonly NoteEntry[]): NoteEntry | null {
  const alive = entries.filter(isNoteEntryAlive).sort(compareNoteEntriesByCreatedAtDesc)
  return alive[0] ?? null
}

/**
 * 批量聚合一批摘录的存活批注摘要（按 memoryItemId 分组）。
 * 仅取存活原话 body（按 createdAt 倒序取最新一条）+ 存活总数；无存活节点不写入表。
 */
export function summarizeAliveNotesByMemoryItemId(
  entries: readonly NoteEntry[],
  memoryItemIds: ReadonlySet<string>
): Record<string, MemoryItemNoteSummary> {
  if (memoryItemIds.size === 0 || entries.length === 0) {
    return {}
  }
  const grouped = new Map<string, Array<NoteEntry & { body: string }>>()
  for (const row of entries) {
    if (
      row.anchorKind !== 'memory_item' ||
      !row.memoryItemId ||
      !memoryItemIds.has(row.memoryItemId) ||
      !isNoteEntryAlive(row)
    ) {
      continue
    }
    const bucket = grouped.get(row.memoryItemId)
    if (bucket) {
      bucket.push(row)
    } else {
      grouped.set(row.memoryItemId, [row])
    }
  }
  const summaries: Record<string, MemoryItemNoteSummary> = {}
  for (const [memoryItemId, bucket] of grouped) {
    bucket.sort(compareNoteEntriesByCreatedAtDesc)
    const latest = bucket[0]
    if (!latest) continue
    summaries[memoryItemId] = {
      latestBody: latest.body.trim(),
      count: bucket.length
    }
  }
  return summaries
}

/** 按锚点种类返回新写 body 上限。 */
export function noteEntryClientMaxForAnchor(anchorKind: NoteEntryAnchorKind): number {
  return anchorKind === 'bookmark_url'
    ? NOTE_ENTRY_BOOKMARK_CLIENT_MAX
    : NOTE_ENTRY_EXCERPT_CLIENT_MAX
}
