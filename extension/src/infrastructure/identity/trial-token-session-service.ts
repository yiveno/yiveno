/**
 * 试用令牌本机会话读写（chrome.storage.local）。
 */

import {
  TRIAL_TOKEN_SESSION_STORAGE_KEY,
  TrialTokenSessionSchema,
  type TrialTokenSession
} from '@/core/identity/trial-token-session'
import {
  readChromeStorageLocal,
  removeChromeStorageLocal,
  writeChromeStorageLocal
} from '@/infrastructure/storage/chrome-storage-local'

export async function getTrialTokenSession(): Promise<TrialTokenSession | null> {
  return readChromeStorageLocal(TRIAL_TOKEN_SESSION_STORAGE_KEY, TrialTokenSessionSchema)
}

export async function setTrialTokenSession(session: TrialTokenSession): Promise<void> {
  const parsed = TrialTokenSessionSchema.parse(session)
  await writeChromeStorageLocal(TRIAL_TOKEN_SESSION_STORAGE_KEY, parsed)
}

export async function clearTrialTokenSession(): Promise<void> {
  await removeChromeStorageLocal(TRIAL_TOKEN_SESSION_STORAGE_KEY)
}
