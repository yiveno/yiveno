/**
 * 残留桶 provenance 与同账号退出回迁标记（chrome.storage.local）。
 */

import {
  RESIDUAL_PROVENANCE_STORAGE_KEY,
  ResidualProvenanceMapSchema,
  SIGNOUT_REMAP_MARKER_STORAGE_KEY,
  SignOutRemapMarkerSchema,
  type ResidualProvenanceMap,
  type ResidualProvenanceOrigin,
  type SignOutRemapMarker
} from '@/core/identity/residual-provenance'
import {
  readChromeStorageLocal,
  removeChromeStorageLocal,
  writeChromeStorageLocal
} from '@/infrastructure/storage/chrome-storage-local'

/** 读取残留 provenance 全表。 */
export async function getResidualProvenanceMap(): Promise<ResidualProvenanceMap> {
  const existing = await readChromeStorageLocal(
    RESIDUAL_PROVENANCE_STORAGE_KEY,
    ResidualProvenanceMapSchema
  )
  return existing ?? {}
}

/**
 * 记录某 owner 桶来源。已有记录不覆盖（保留首次 since）。
 */
export async function recordResidualProvenance(
  ownerId: string,
  origin: ResidualProvenanceOrigin
): Promise<void> {
  const current = await getResidualProvenanceMap()
  if (current[ownerId]) {
    return
  }
  const next: ResidualProvenanceMap = {
    ...current,
    [ownerId]: {
      origin,
      since: new Date().toISOString()
    }
  }
  await writeChromeStorageLocal(RESIDUAL_PROVENANCE_STORAGE_KEY, next)
}

/** 删除已处置 owner 的 provenance 记录。 */
export async function clearResidualProvenanceForOwners(ownerIds: string[]): Promise<void> {
  if (ownerIds.length === 0) {
    return
  }
  const current = await getResidualProvenanceMap()
  let changed = false
  const next: ResidualProvenanceMap = { ...current }
  for (const ownerId of ownerIds) {
    if (ownerId in next) {
      delete next[ownerId]
      changed = true
    }
  }
  if (!changed) {
    return
  }
  if (Object.keys(next).length === 0) {
    await removeChromeStorageLocal(RESIDUAL_PROVENANCE_STORAGE_KEY)
    return
  }
  await writeChromeStorageLocal(RESIDUAL_PROVENANCE_STORAGE_KEY, next)
}

/** 读取同账号回迁标记。 */
export async function getSignOutRemapMarker(): Promise<SignOutRemapMarker | null> {
  return readChromeStorageLocal(SIGNOUT_REMAP_MARKER_STORAGE_KEY, SignOutRemapMarkerSchema)
}

/** 写入同账号回迁标记。 */
export async function writeSignOutRemapMarker(accountId: string): Promise<void> {
  const marker: SignOutRemapMarker = {
    accountId,
    remappedAt: new Date().toISOString()
  }
  const parsed = SignOutRemapMarkerSchema.parse(marker)
  await writeChromeStorageLocal(SIGNOUT_REMAP_MARKER_STORAGE_KEY, parsed)
}

/** 清除同账号回迁标记。 */
export async function clearSignOutRemapMarker(): Promise<void> {
  await removeChromeStorageLocal(SIGNOUT_REMAP_MARKER_STORAGE_KEY)
}

/** 清空残留 provenance 全表（整机 purge / clear_local）。 */
export async function clearAllResidualProvenance(): Promise<void> {
  await removeChromeStorageLocal(RESIDUAL_PROVENANCE_STORAGE_KEY)
}
