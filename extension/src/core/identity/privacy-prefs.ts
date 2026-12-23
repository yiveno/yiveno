import { z } from 'zod'

/**
 * 隐私说明确认水位。
 * 说明文案重大变更时递增 PRIVACY_NOTICE_VERSION，迫使重新确认后再开同步。
 */
/**
 * v6：云同步范围扩至书签附注与完整 URL（含 query）副本（ADR-033 批 C）。
 * v7：摘录图片字节经 R2 预签名上云（ADR-035 · image-sync F）；须重新确认后跑图片通道。
 */
export const PRIVACY_NOTICE_VERSION = 7 as const

/** v6 起：文本摘录 / 亲写偏好 / 书签附注等既有云同步面。 */
export const PRIVACY_BASE_SYNC_ACK_VERSION = 6 as const

/** v7 起：摘录图片字节上传通道。 */
export const PRIVACY_IMAGE_SYNC_ACK_VERSION = 7 as const

/** chrome.storage.local 键。 */
export const PRIVACY_PREFS_STORAGE_KEY = 'yiveno:privacy_prefs' as const

export const PrivacyPrefsSchema = z.object({
  /** 已确认的隐私说明版本；未确认则为 undefined */
  noticeAckedVersion: z.number().int().positive().optional(),
  /** 确认时间 ISO */
  noticeAckedAt: z.string().datetime().optional()
})

export type PrivacyPrefs = z.infer<typeof PrivacyPrefsSchema>

/** 默认：未确认。 */
export function createDefaultPrivacyPrefs(): PrivacyPrefs {
  return {}
}

/** 是否已确认当前说明版本（= 图片通道 v7）。 */
export function hasAckedCurrentPrivacyNotice(prefs: PrivacyPrefs): boolean {
  return hasAckedImageSyncPrivacy(prefs)
}

/** 文本 / 既有 asset 通道：ack ≥ v6 即可。 */
export function hasAckedBaseSyncPrivacy(prefs: PrivacyPrefs): boolean {
  const v = prefs.noticeAckedVersion
  return typeof v === 'number' && v >= PRIVACY_BASE_SYNC_ACK_VERSION
}

/** 图片字节上传通道：须 ack ≥ v7。 */
export function hasAckedImageSyncPrivacy(prefs: PrivacyPrefs): boolean {
  const v = prefs.noticeAckedVersion
  return typeof v === 'number' && v >= PRIVACY_IMAGE_SYNC_ACK_VERSION
}
