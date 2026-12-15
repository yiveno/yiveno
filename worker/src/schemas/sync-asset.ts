/**
 * 云同步 asset 通道 Zod（ADR-033）。
 * 字段 camelCase 与扩展侧对齐；服务端盲 upsert，LWW 在客户端。
 */

import { z } from 'zod'

/** 亲写偏好原文上限（与扩展 USER_PREFERENCE_TEXT_MAX 对齐）。 */
export const USER_PREFERENCE_ASSET_TEXT_MAX = 20000 as const

/**
 * 书签附注服务端上限。
 * 客户端新写 cap 5000（批 C）；此处放宽至 20000 是为存量超限可原样上云一次，禁止截断。
 */
export const BOOKMARK_NOTE_ASSET_NOTE_MAX = 20000 as const

/** url / url_key 防滥用上限；超限 → invalid_payload，不截断。 */
export const BOOKMARK_NOTE_URL_MAX = 4096 as const

/** 亲写偏好 asset 行（云端单例；墓碑 text 可空）。 */
export const UserPreferenceAssetSchema = z
  .object({
    id: z.uuid(),
    ownerId: z.uuid(),
    /** 存活行须非空；墓碑可空 */
    text: z.string().max(USER_PREFERENCE_ASSET_TEXT_MAX).nullable(),
    source: z.string().min(1).max(64),
    sourceLabel: z.string().min(1).max(80).optional(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    deletedAt: z.iso.datetime().nullable().optional()
  })
  .refine(
    row => {
      const tombstone = row.deletedAt != null
      if (tombstone) return true
      return typeof row.text === 'string' && row.text.length > 0
    },
    { message: 'preference_text_required_when_alive', path: ['text'] }
  )

export type UserPreferenceAsset = z.infer<typeof UserPreferenceAssetSchema>

/** 书签附注 asset 行（按 url_key；墓碑 note 可空）。 */
export const BookmarkNoteAssetSchema = z
  .object({
    ownerId: z.uuid(),
    urlKey: z.string().min(1).max(BOOKMARK_NOTE_URL_MAX),
    url: z.string().min(1).max(BOOKMARK_NOTE_URL_MAX),
    /** 存活行须非空；墓碑可空 */
    note: z.string().max(BOOKMARK_NOTE_ASSET_NOTE_MAX).nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
    deletedAt: z.iso.datetime().nullable().optional()
  })
  .refine(
    row => {
      const tombstone = row.deletedAt != null
      if (tombstone) return true
      return typeof row.note === 'string' && row.note.length > 0
    },
    { message: 'bookmark_note_required_when_alive', path: ['note'] }
  )

export type BookmarkNoteAsset = z.infer<typeof BookmarkNoteAssetSchema>
