import { STORAGE_KEYS } from '@yiveno/types'
/**
 * 批 D：已退役的 Supabase Auth 会话存储键（仅供启动清理引用）。
 * 正式身份只认 device_session / trial token。
 */

/** 旧 chrome.storage.local 键；启动时删除。 */
export const LEGACY_AUTH_SESSION_STORAGE_KEY = STORAGE_KEYS.AUTH_SESSION
