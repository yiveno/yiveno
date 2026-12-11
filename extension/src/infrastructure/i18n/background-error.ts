import type { AccountSyncErrorCode } from '@/core/messaging/account-sync-messages'
import type { CommandsErrorCode } from '@/core/messaging/commands-messages'
import type { ImportErrorCode } from '@/core/messaging/import-messages'
import type { LocalMemoryImportErrorCode } from '@/core/memory/local-memory-import-error'
import type { ChromeBookmarkImportErrorCode } from '@/core/memory/chrome-bookmark-import-state'
import type { RecallErrorCode } from '@/core/messaging/recall-messages'
import type { SettingsErrorCode } from '@/core/messaging/settings-messages'
import type { MessageKey } from '@/infrastructure/i18n/message-keys'
import { t } from '@/infrastructure/i18n/t'

const SETTINGS_ERROR_MESSAGE_KEYS: Record<SettingsErrorCode, MessageKey> = {
  SETTINGS_READ_FAILED: 'settings_error_load',
  SETTINGS_UPDATE_FAILED: 'settings_error_update',
  AI_HOSTED_QUOTA_AUTH_REQUIRED: 'settings_ai_quota_sign_in',
  AI_HOSTED_QUOTA_FAILED: 'settings_ai_quota_failed_server',
  AI_HOSTED_QUOTA_OFFLINE: 'settings_ai_quota_failed_offline'
}

const ACCOUNT_SYNC_ERROR_MESSAGE_KEYS: Record<AccountSyncErrorCode, MessageKey> = {
  AUTH_NOT_CONFIGURED: 'settings_error_auth_not_configured',
  AUTH_SIGN_IN_FAILED: 'settings_error_auth_sign_in',
  AUTH_CONNECT_WEBSITE_FAILED: 'sidepanel_website_connect_failed',
  AUTH_SIGN_OUT_FAILED: 'settings_error_auth_sign_out',
  AUTH_STATE_READ_FAILED: 'settings_error_auth_state',
  AUTH_PROFILE_REFRESH_FAILED: 'settings_error_auth_profile_refresh',
  /** 探测失败对用户静默；映射仅满足 Record 完备 */
  WEBSITE_AUTH_PROBE_FAILED: 'settings_error_auth_state',
  SYNC_NOT_AUTHENTICATED: 'settings_error_sync_not_authenticated',
  SYNC_PRO_REQUIRED: 'settings_error_sync_pro_required',
  SYNC_STATUS_FAILED: 'settings_error_sync_status',
  SYNC_PREFS_UPDATE_FAILED: 'settings_error_sync_prefs',
  SYNC_REPLACE_LOCAL_FAILED: 'settings_error_sync_replace_local',
  SYNC_REPLACE_LOCAL_EMPTY: 'settings_error_sync_replace_local_empty',
  SYNC_REPLACE_REMOTE_FAILED: 'settings_error_sync_replace_remote',
  SYNC_MERGE_FAILED: 'settings_error_sync_merge',
  SYNC_INCREMENTAL_FAILED: 'settings_error_sync_incremental',
  SYNC_INCREMENTAL_OFFLINE: 'settings_error_sync_incremental_offline',
  SYNC_PULL_LIMIT_EXCEEDED: 'settings_error_sync_pull_limit_exceeded',
  SYNC_PULL_COUNT_MISMATCH: 'settings_error_sync_pull_count_mismatch',
  PRIVACY_NOTICE_REQUIRED: 'settings_error_privacy_notice_required',
  PRIVACY_ACK_FAILED: 'settings_error_privacy_ack',
  CLOUD_DELETE_FAILED: 'settings_error_cloud_delete',
  ACCOUNT_DELETE_FAILED: 'settings_error_account_delete',
  LOCAL_EXPORT_FAILED: 'settings_error_local_export',
  LOCAL_CLEAR_FAILED: 'settings_error_local_clear',
  LOCAL_RECALL_ADAPTATION_CLEAR_FAILED: 'settings_error_local_recall_adaptation_clear',
  LOGIN_MIGRATION_STATUS_FAILED: 'settings_error_login_migration_status',
  LOGIN_MIGRATION_FAILED: 'settings_error_login_migration',
  SUBSCRIPTION_STATUS_FAILED: 'settings_error_subscription_status',
  MCP_REMOTE_UPDATE_FAILED: 'settings_mcp_remote_sync_failed',
  AUTH_PROMOTE_INVALID_EMAIL: 'settings_promote_error_invalid_email',
  AUTH_PROMOTE_EMAIL_CONFLICT: 'settings_bind_error_email_conflict',
  AUTH_PROMOTE_FAILED: 'settings_promote_error_failed',
  AUTH_PROMOTE_NOT_ANONYMOUS: 'settings_promote_error_not_anonymous',
  AUTH_BIND_CAPTCHA_REQUIRED: 'settings_bind_error_captcha',
  AUTH_BIND_FAILED: 'settings_bind_error_failed',
  AUTH_CLAIM_FAILED: 'settings_bind_error_failed',
  ACCOUNT_DEVICES_FAILED: 'settings_account_devices_load_failed',
  ACCOUNT_DEVICES_NOT_SIGNED_IN: 'settings_error_auth_state',
  BILLING_PORTAL_FAILED: 'settings_usage_manage_plan_failed',
  BILLING_PORTAL_NOT_PRO: 'settings_usage_manage_plan_not_pro',
  PREFERRED_NAME_NOT_SIGNED_IN: 'settings_error_auth_state',
  PREFERRED_NAME_UPDATE_FAILED: 'settings_error_update'
}

const RECALL_ERROR_MESSAGE_KEYS: Record<RecallErrorCode, MessageKey> = {
  RECALL_FAILED: 'popup_recall_failed'
}

const CHROME_BOOKMARK_IMPORT_ERROR_MESSAGE_KEYS: Record<ChromeBookmarkImportErrorCode, MessageKey> =
  {
    BOOKMARK_IMPORT_FAILED: 'popup_import_failed_fallback',
    BOOKMARK_IMPORT_READ_FAILED: 'error_bookmark_import_read_failed',
    BOOKMARK_IMPORT_WRITE_FAILED: 'error_bookmark_import_write_failed'
  }

const IMPORT_ERROR_MESSAGE_KEYS: Record<ImportErrorCode, MessageKey> = {
  IMPORT_STATUS_READ_FAILED: 'error_import_status_read_failed',
  VAULT_TREE_READ_FAILED: 'vault_load_failed',
  COLD_START_STATUS_READ_FAILED: 'error_cold_start_status_read_failed',
  GS_CLUE_SAMPLES_FAILED: 'error_gs_clue_samples_failed',
  BEHAVIOR_IMPORT_STATUS_READ_FAILED: 'error_behavior_import_status_read_failed',
  BEHAVIOR_IMPORT_START_FAILED: 'error_behavior_import_start_failed',
  BEHAVIOR_CLEAR_FAILED: 'error_behavior_clear_failed'
}

const COMMANDS_ERROR_MESSAGE_KEYS: Record<CommandsErrorCode, MessageKey> = {
  COMMANDS_READ_FAILED: 'settings_error_load_commands',
  SHORTCUTS_PAGE_OPEN_FAILED: 'settings_error_open_shortcuts',
  RECALL_SHELL_OPEN_FAILED: 'selection_toolbar_open_recall_failed',
  NAVIGATE_TAB_FAILED: 'popup_navigate_tab_failed'
}

const LOCAL_MEMORY_IMPORT_ERROR_MESSAGE_KEYS: Record<LocalMemoryImportErrorCode, MessageKey> = {
  LOCAL_IMPORT_INVALID_FORMAT: 'error_local_import_invalid_format',
  LOCAL_IMPORT_UNSUPPORTED_VERSION: 'error_local_import_unsupported_version',
  LOCAL_IMPORT_EMPTY: 'error_local_import_empty',
  LOCAL_IMPORT_IN_PROGRESS: 'error_local_import_in_progress',
  LOCAL_IMPORT_FAILED: 'error_local_import_failed'
}

/** Settings errorCode → 用户文案。 */
export function tSettingsError(errorCode: SettingsErrorCode): string {
  return t(SETTINGS_ERROR_MESSAGE_KEYS[errorCode])
}

/** 账户 / 同步 errorCode → 用户文案。 */
export function tAccountSyncError(errorCode: AccountSyncErrorCode): string {
  const key = ACCOUNT_SYNC_ERROR_MESSAGE_KEYS[errorCode]
  if (!key) {
    return t('settings_account_devices_load_failed')
  }
  return t(key)
}

/**
 * 设备列表 / 改名 / 撤销失败文案：按 Worker / 网络 detail 诚实分流，禁止一律 load_failed。
 */
export function formatAccountDevicesError(input: {
  errorCode: AccountSyncErrorCode
  error?: string
}): string {
  if (input.errorCode === 'ACCOUNT_DEVICES_NOT_SIGNED_IN') {
    return tAccountSyncError(input.errorCode)
  }
  const detail = input.error?.trim() ?? ''
  if (detail === 'offline') {
    return t('settings_account_devices_offline')
  }
  if (detail === 'anonymous_not_allowed') {
    return t('settings_account_devices_anonymous_not_allowed')
  }
  if (
    detail === 'invalid_token' ||
    detail === 'missing_authorization' ||
    detail === 'http_401' ||
    /^http_401\b/.test(detail)
  ) {
    return t('settings_account_devices_unauthorized')
  }
  if (
    detail === 'kv_unavailable' ||
    detail === 'auth_unavailable' ||
    detail === 'kv_not_configured' ||
    detail === 'devices_list_failed'
  ) {
    return t('settings_account_devices_unavailable')
  }
  if (detail) {
    return `${t('settings_account_devices_load_failed')}（${detail}）`
  }
  return t('settings_account_devices_load_failed')
}

/** Recall errorCode → 用户文案。 */
export function tRecallError(errorCode: RecallErrorCode): string {
  return t(RECALL_ERROR_MESSAGE_KEYS[errorCode])
}

/** Chrome 书签导入 errorCode → 用户文案。 */
export function tChromeBookmarkImportError(errorCode: ChromeBookmarkImportErrorCode): string {
  return t(CHROME_BOOKMARK_IMPORT_ERROR_MESSAGE_KEYS[errorCode])
}

/** Import / 书签树 API errorCode → 用户文案。 */
export function tImportError(errorCode: ImportErrorCode): string {
  return t(IMPORT_ERROR_MESSAGE_KEYS[errorCode])
}

/** Commands errorCode → 用户文案。 */
export function tCommandsError(errorCode: CommandsErrorCode): string {
  return t(COMMANDS_ERROR_MESSAGE_KEYS[errorCode])
}

/** 本地 Backup 恢复 errorCode → 用户文案。 */
export function tLocalMemoryImportError(errorCode: LocalMemoryImportErrorCode): string {
  return t(LOCAL_MEMORY_IMPORT_ERROR_MESSAGE_KEYS[errorCode])
}
