/**
 * Vite alias：@/infrastructure/identity/local-profile-service
 * 使 getCurrentOwnerId 返回当前 persona 语料 ownerId（与注入命题一致）。
 */

import {
  ACCOUNT_BINDING_STORAGE_KEY,
  AccountBindingSchema,
  LOCAL_PROFILE_STORAGE_KEY,
  LocalProfileSchema,
  createLocalProfile,
  type AccountBinding,
  type LocalProfile
} from '@/core/identity/local-profile'
import {
  readChromeStorageLocal,
  removeChromeStorageLocal,
  writeChromeStorageLocal
} from '@/infrastructure/storage/chrome-storage-local'
import { getEvalOwnerId } from './eval-notes-store'

export async function getOrCreateLocalProfile(): Promise<LocalProfile> {
  const existing = await readChromeStorageLocal(LOCAL_PROFILE_STORAGE_KEY, LocalProfileSchema)
  if (existing) return existing
  const profile = createLocalProfile()
  await writeChromeStorageLocal(LOCAL_PROFILE_STORAGE_KEY, profile)
  return profile
}

export async function getAccountBinding(): Promise<AccountBinding | null> {
  return readChromeStorageLocal(ACCOUNT_BINDING_STORAGE_KEY, AccountBindingSchema)
}

export async function setAccountBinding(binding: AccountBinding): Promise<void> {
  await writeChromeStorageLocal(ACCOUNT_BINDING_STORAGE_KEY, binding)
}

export async function clearAccountBinding(): Promise<void> {
  await removeChromeStorageLocal(ACCOUNT_BINDING_STORAGE_KEY)
}

export async function getCurrentOwnerId(): Promise<string> {
  const forced = getEvalOwnerId()
  if (forced) return forced
  const [profile, binding] = await Promise.all([getOrCreateLocalProfile(), getAccountBinding()])
  return binding?.accountId ?? profile.localProfileId
}
