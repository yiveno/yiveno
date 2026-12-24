/**
 * 账户登录与云同步 Background 编排（兼容桶：仅 re-export 仍经本桶引用的符号）。
 * 新调用方优先直连各域 handler；message-map 已直连域文件。
 */
export { resetMemorySyncLifecycleForTests } from '@/background/handlers/account-sync-lifecycle'
export {
  handleAuthSignOut,
  handleGetAuthState,
  handleRefreshAuthProfile
} from '@/background/handlers/account-auth-handlers'
export { handleGetSyncStatus } from '@/background/handlers/account-sync-status-handlers'
export { handleSetSyncEnabled } from '@/background/handlers/account-sync-enable-handlers'
export { handleSyncMergeLocalAndRemote } from '@/background/handlers/account-sync-merge-handlers'
export { handleIncrementalMemorySync } from '@/background/handlers/account-sync-incremental-wrap-handlers'
export {
  handleSyncReplaceWithLocal,
  handleSyncReplaceWithRemote
} from '@/background/handlers/account-sync-replace-handlers'
export {
  handleDeleteCloudMemory,
  handleDeleteAccount,
  handleExportLocalMemory,
  handleClearLocalMemory,
  handleClearLocalRecallAdaptation
} from '@/background/handlers/account-vault-handlers'
