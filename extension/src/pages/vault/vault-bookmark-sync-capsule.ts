/**
 * 金库书签 tab 顶部同步胶囊：开 / 关 / 同步中 / 未知四态。
 * 与 Settings 共用 chromeBookmarkSyncEnabled；同步中优先于开关落定文案。
 */

import type { AppIconName } from '@/ui/icons/icon-paths'

/** 胶囊可见态（契约测四态）。 */
export type VaultBookmarkSyncCapsuleKind =
  | 'unknown' // 开关尚未读到：定高占位、不预设开/关
  | 'on' // 自动收录已开
  | 'off' // 自动收录已关
  | 'syncing' // 首次全量/跟随同步中（禁用防重复点）

/**
 * 派生胶囊四态。
 * 同步中优先；否则按开关 null/true/false。
 */
export function resolveVaultBookmarkSyncCapsuleKind(input: {
  chromeBookmarkSyncEnabled: boolean | null
  syncing: boolean
}): VaultBookmarkSyncCapsuleKind {
  if (input.syncing) {
    return 'syncing'
  }
  if (input.chromeBookmarkSyncEnabled === null) {
    return 'unknown'
  }
  return input.chromeBookmarkSyncEnabled ? 'on' : 'off'
}

/** 胶囊短文案 i18n key；unknown 无文案（定高空槽）。 */
export function resolveVaultBookmarkSyncCapsuleMessageKey(
  kind: VaultBookmarkSyncCapsuleKind
):
  | 'vault_bookmark_sync_capsule_on'
  | 'vault_bookmark_sync_capsule_off'
  | 'vault_bookmark_sync_capsule_syncing'
  | null {
  switch (kind) {
    case 'on':
      return 'vault_bookmark_sync_capsule_on'
    case 'off':
      return 'vault_bookmark_sync_capsule_off'
    case 'syncing':
      return 'vault_bookmark_sync_capsule_syncing'
    case 'unknown':
      return null
  }
}

/** 胶囊图标；unknown 无图标。 */
export function resolveVaultBookmarkSyncCapsuleIcon(
  kind: VaultBookmarkSyncCapsuleKind
): AppIconName | null {
  switch (kind) {
    case 'on':
    case 'syncing':
      return 'refresh'
    case 'off':
      return 'refresh_off'
    case 'unknown':
      return null
  }
}

/**
 * 是否可点击切换（未知 / 同步中不可；写入 busy 由调用方另拦）。
 */
export function isVaultBookmarkSyncCapsuleInteractive(kind: VaultBookmarkSyncCapsuleKind): boolean {
  return kind === 'on' || kind === 'off'
}
