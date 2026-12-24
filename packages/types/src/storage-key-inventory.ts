/**
 * Storage key 清单（P1c 只建清单，不改调用点；P2 再迁引用）。
 * clearOnSignOut=true → 退出/换号须清（与 account-scoped-cache-registry 对齐意图）。
 * prefix=true → 值为前缀，非完整 key。
 */

export type StorageKeyInventoryEntry = {
  key: string
  /** 前缀登记（非完整 key） */
  prefix?: boolean
  /** 退出/换号清理意图；本批不接线 */
  clearOnSignOut: boolean
  note?: string
}

/**
 * 本机 chrome.storage / 相关键清单（抽样权威面；完整清册仍以 extension 注册表为准）。
 * P2：调用点改 import 本表 key 常量。
 */
export const STORAGE_KEY_INVENTORY: readonly StorageKeyInventoryEntry[] = Object.freeze([
  { key: 'yiveno:device_session', clearOnSignOut: false, note: '会话核心；handoff/退出单独写' },
  { key: 'yiveno:account_binding', clearOnSignOut: false, note: '会话核心' },
  { key: 'yiveno:auth_session', clearOnSignOut: false, note: '遗留；启动清' },
  { key: 'yiveno:trial_token_session', clearOnSignOut: false, note: '安装级试用' },
  { key: 'yiveno:extension_install_id', clearOnSignOut: false, note: '安装指纹' },
  { key: 'yiveno:local_profile', clearOnSignOut: false, note: '本机档' },
  { key: 'yiveno:sync_prefs', clearOnSignOut: true },
  { key: 'yiveno:sync_runtime', clearOnSignOut: true },
  { key: 'yiveno.subscriptionSnapshot', clearOnSignOut: true },
  { key: 'yiveno.data.account.context', clearOnSignOut: true },
  { key: 'yiveno.data.account.subscription', clearOnSignOut: true },
  { key: 'yiveno.data.account.preferred_name', clearOnSignOut: true },
  { key: 'yiveno.data.ai.hosted_quota', clearOnSignOut: true },
  { key: 'yiveno:auth_last_validated_at', clearOnSignOut: true },
  { key: 'yiveno:auth_last_refreshed_at', clearOnSignOut: true },
  { key: 'yiveno:hosted_quota_backoff', clearOnSignOut: true },
  { key: 'yiveno:account_context_backoff', clearOnSignOut: true },
  { key: 'yiveno.embedQuotaBreaker', clearOnSignOut: true },
  { key: 'yiveno.embedTransientBreaker', clearOnSignOut: true },
  { key: 'yiveno.portraitClusterCache', clearOnSignOut: true },
  { key: 'yiveno.portraitNarrativeCache', clearOnSignOut: true },
  { key: 'yiveno.userSettings', clearOnSignOut: false, note: '设备级设置' },
  { key: 'yiveno.colorModePreference', clearOnSignOut: false },
  { key: 'yiveno.accentPreference', clearOnSignOut: false },
  { key: 'yiveno.voiceMicGranted', clearOnSignOut: false },
  { key: 'yiveno.captureEchoCooldown', clearOnSignOut: false },
  { key: 'yiveno:pending_vault_purge', clearOnSignOut: false, note: '退出后清库票据' },
  { key: 'yiveno.data.', prefix: true, clearOnSignOut: true, note: '账号数据信封前缀' },
  { key: 'yiveno.dev.', prefix: true, clearOnSignOut: false, note: '本机 DEV 前缀' }
])
