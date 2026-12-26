/**
 * Storage key 注册表（跨端契约单点）。
 * clearOnSignOut=true → 退出/换号须清（由 account-scoped-cache-registry 覆盖）。
 * prefix=true → 值为前缀，非完整 key。
 * 调用点须引用 STORAGE_KEYS / 本表导出常量；禁止再写同义裸字符串副本。
 */

export type StorageKeyInventoryEntry = {
  key: string
  /** 前缀登记（非完整 key） */
  prefix?: boolean
  /** 退出/换号清理意图 */
  clearOnSignOut: boolean
  note?: string
}

/** 完整 key / 前缀闭集（与清单条目一一对应） */
export const STORAGE_KEYS = {
  DEVICE_SESSION: 'yiveno:device_session',
  ACCOUNT_BINDING: 'yiveno:account_binding',
  AUTH_SESSION: 'yiveno:auth_session',
  TRIAL_TOKEN_SESSION: 'yiveno:trial_token_session',
  EXTENSION_INSTALL_ID: 'yiveno:extension_install_id',
  LOCAL_PROFILE: 'yiveno:local_profile',
  SYNC_PREFS: 'yiveno:sync_prefs',
  SYNC_RUNTIME: 'yiveno:sync_runtime',
  SUBSCRIPTION_SNAPSHOT: 'yiveno.subscriptionSnapshot',
  DATA_ACCOUNT_CONTEXT: 'yiveno.data.account.context',
  DATA_ACCOUNT_SUBSCRIPTION: 'yiveno.data.account.subscription',
  DATA_ACCOUNT_PREFERRED_NAME: 'yiveno.data.account.preferred_name',
  DATA_AI_HOSTED_QUOTA: 'yiveno.data.ai.hosted_quota',
  AUTH_LAST_VALIDATED_AT: 'yiveno:auth_last_validated_at',
  AUTH_LAST_REFRESHED_AT: 'yiveno:auth_last_refreshed_at',
  HOSTED_QUOTA_BACKOFF: 'yiveno:hosted_quota_backoff',
  ACCOUNT_CONTEXT_BACKOFF: 'yiveno:account_context_backoff',
  EMBED_QUOTA_BREAKER: 'yiveno.embedQuotaBreaker',
  EMBED_TRANSIENT_BREAKER: 'yiveno.embedTransientBreaker',
  PORTRAIT_CLUSTER_CACHE: 'yiveno.portraitClusterCache',
  PORTRAIT_NARRATIVE_CACHE: 'yiveno.portraitNarrativeCache',
  /** LLM 理解层 parse 缓存（chrome.storage.session；SW 休眠可 hydrate） */
  LLM_PARSE_CACHE: 'yiveno.llmParseCache',
  USER_SETTINGS: 'yiveno.userSettings',
  COLOR_MODE_PREFERENCE: 'yiveno.colorModePreference',
  ACCENT_PREFERENCE: 'yiveno.accentPreference',
  VOICE_MIC_GRANTED: 'yiveno.voiceMicGranted',
  CAPTURE_ECHO_COOLDOWN: 'yiveno.captureEchoCooldown',
  PENDING_VAULT_PURGE: 'yiveno:pending_vault_purge',
  /** 账号数据信封前缀（非完整 key） */
  DATA_ENVELOPE_PREFIX: 'yiveno.data.',
  /** 本机 DEV 前缀（非完整 key） */
  DEV_PREFIX: 'yiveno.dev.'
} as const

export type StorageKeyConstant = (typeof STORAGE_KEYS)[keyof typeof STORAGE_KEYS]

/**
 * 本机 chrome.storage / 相关键清单。
 * 完整清册仍以 extension account-scoped-cache-registry + 本表为准。
 */
export const STORAGE_KEY_INVENTORY: readonly StorageKeyInventoryEntry[] = Object.freeze([
  { key: STORAGE_KEYS.DEVICE_SESSION, clearOnSignOut: false, note: '会话核心；handoff/退出单独写' },
  { key: STORAGE_KEYS.ACCOUNT_BINDING, clearOnSignOut: false, note: '会话核心' },
  { key: STORAGE_KEYS.AUTH_SESSION, clearOnSignOut: false, note: '遗留；启动清' },
  { key: STORAGE_KEYS.TRIAL_TOKEN_SESSION, clearOnSignOut: false, note: '安装级试用' },
  { key: STORAGE_KEYS.EXTENSION_INSTALL_ID, clearOnSignOut: false, note: '安装指纹' },
  { key: STORAGE_KEYS.LOCAL_PROFILE, clearOnSignOut: false, note: '本机档' },
  { key: STORAGE_KEYS.SYNC_PREFS, clearOnSignOut: true },
  { key: STORAGE_KEYS.SYNC_RUNTIME, clearOnSignOut: true },
  { key: STORAGE_KEYS.SUBSCRIPTION_SNAPSHOT, clearOnSignOut: true },
  { key: STORAGE_KEYS.DATA_ACCOUNT_CONTEXT, clearOnSignOut: true },
  { key: STORAGE_KEYS.DATA_ACCOUNT_SUBSCRIPTION, clearOnSignOut: true },
  { key: STORAGE_KEYS.DATA_ACCOUNT_PREFERRED_NAME, clearOnSignOut: true },
  { key: STORAGE_KEYS.DATA_AI_HOSTED_QUOTA, clearOnSignOut: true },
  { key: STORAGE_KEYS.AUTH_LAST_VALIDATED_AT, clearOnSignOut: true },
  { key: STORAGE_KEYS.AUTH_LAST_REFRESHED_AT, clearOnSignOut: true },
  { key: STORAGE_KEYS.HOSTED_QUOTA_BACKOFF, clearOnSignOut: true },
  { key: STORAGE_KEYS.ACCOUNT_CONTEXT_BACKOFF, clearOnSignOut: true },
  { key: STORAGE_KEYS.EMBED_QUOTA_BREAKER, clearOnSignOut: true },
  { key: STORAGE_KEYS.EMBED_TRANSIENT_BREAKER, clearOnSignOut: true },
  { key: STORAGE_KEYS.PORTRAIT_CLUSTER_CACHE, clearOnSignOut: true },
  { key: STORAGE_KEYS.PORTRAIT_NARRATIVE_CACHE, clearOnSignOut: true },
  {
    key: STORAGE_KEYS.LLM_PARSE_CACHE,
    clearOnSignOut: true,
    note: 'LLM parse session 缓存；退登/换号清'
  },
  { key: STORAGE_KEYS.USER_SETTINGS, clearOnSignOut: false, note: '设备级设置' },
  { key: STORAGE_KEYS.COLOR_MODE_PREFERENCE, clearOnSignOut: false },
  { key: STORAGE_KEYS.ACCENT_PREFERENCE, clearOnSignOut: false },
  { key: STORAGE_KEYS.VOICE_MIC_GRANTED, clearOnSignOut: false },
  { key: STORAGE_KEYS.CAPTURE_ECHO_COOLDOWN, clearOnSignOut: false },
  { key: STORAGE_KEYS.PENDING_VAULT_PURGE, clearOnSignOut: false, note: '退出后清库票据' },
  {
    key: STORAGE_KEYS.DATA_ENVELOPE_PREFIX,
    prefix: true,
    clearOnSignOut: true,
    note: '账号数据信封前缀'
  },
  { key: STORAGE_KEYS.DEV_PREFIX, prefix: true, clearOnSignOut: false, note: '本机 DEV 前缀' }
])

/** 清单内完整 key（不含前缀项） */
export const STORAGE_KEY_EXACT_VALUES: readonly string[] = Object.freeze(
  STORAGE_KEY_INVENTORY.filter(e => !e.prefix).map(e => e.key)
)

/** 退出须清的完整 key（不含前缀；前缀由信封清理覆盖） */
export const STORAGE_KEYS_CLEAR_ON_SIGN_OUT: readonly string[] = Object.freeze(
  STORAGE_KEY_INVENTORY.filter(e => e.clearOnSignOut && !e.prefix).map(e => e.key)
)

/** 退出须清的前缀 */
export const STORAGE_KEY_PREFIXES_CLEAR_ON_SIGN_OUT: readonly string[] = Object.freeze(
  STORAGE_KEY_INVENTORY.filter(e => e.clearOnSignOut && e.prefix).map(e => e.key)
)
