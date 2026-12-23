/**
 * 重登录后自动开云同步（产品裁决 · relogin-session-generation-and-pull）。
 * 条件：真实 Pro + 隐私已 ack + 无待迁移摘录/残留 + 本机可同步摘录为空。
 * 入队既有 SET_SYNC_ENABLED(true)（同核 align_remote）；不绕 ADR-018 / 隐私门禁。
 * 本机非空 → 跳过（禁止静默覆盖合并）。
 */

import { summarizeLoginMigration } from '@/application/identity/login-migration'
import { hasAckedCurrentPrivacyNotice } from '@/core/identity/privacy-prefs'
import { onSessionEpochBump } from '@/core/identity/session-epoch'
import { getAccountBinding } from '@/infrastructure/identity/local-profile-service'
import { getPrivacyPrefs } from '@/infrastructure/identity/privacy-prefs-service'
import { isProActiveFromSnapshot } from '@/infrastructure/identity/subscription-service'
import { getSyncPrefs } from '@/infrastructure/identity/sync-prefs-service'
import { logger } from '@/infrastructure/logging/logger'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'

/** 本 SW 生命周期内已尝试过自动开同步的 accountId（防重复入队）。 */
const attemptedAccountIds = new Set<string>()

/** 退登 / 换号清尝试集，允许新会话再评估。 */
let epochListenRegistered = false
function ensureEpochResetListener(): void {
  if (epochListenRegistered) {
    return
  }
  epochListenRegistered = true
  onSessionEpochBump(() => {
    attemptedAccountIds.clear()
  })
}

export type AutoEnableSyncAfterReloginSkipReason =
  | 'no_binding' // 无账号绑定
  | 'already_enabled' // 同步已开
  | 'already_attempted' // 本会话已尝试
  | 'not_pro' // 非有效 Pro
  | 'privacy_not_acked' // 未确认当前隐私说明
  | 'migration_pending' // ADR-018 门闸仍 pending（含待迁移摘录）
  | 'local_nonempty' // 本机可同步摘录非空，禁止静默合并
  | 'status_failed' // 读同步状态失败

export type AutoEnableSyncAfterReloginResult =
  | { outcome: 'enqueued' }
  | { outcome: 'skipped'; reason: AutoEnableSyncAfterReloginSkipReason }
  | { outcome: 'failed'; error: string }

export type AutoEnableSyncAfterReloginDeps = {
  /** 本机可同步摘录条数（通常 = GET_SYNC_STATUS.localCount） */
  getLocalSyncableCount: () => Promise<number>
  /** 入队 SET_SYNC_ENABLED(true) */
  enqueueSetSyncEnabled: (enabled: true) => Promise<{ ok: boolean; errorCode?: string }>
}

/** 测试 / 退登：清空本会话尝试集。 */
export function resetAutoEnableSyncAfterReloginAttemptsForTests(): void {
  attemptedAccountIds.clear()
}

/**
 * 评估并可能入队自动开同步。
 * 调用方：订阅刷新到真实 Pro 后（Background）。
 */
export async function maybeAutoEnableSyncAfterRelogin(
  deps: AutoEnableSyncAfterReloginDeps
): Promise<AutoEnableSyncAfterReloginResult> {
  ensureEpochResetListener()
  const startedAt = flowStart('MemorySync', '重登录自动开同步评估')
  try {
    const binding = await getAccountBinding()
    if (!binding?.accountId) {
      flowOk('MemorySync', '重登录自动开同步评估', startedAt, {
        outcome: 'skipped',
        reason: 'no_binding'
      })
      return { outcome: 'skipped', reason: 'no_binding' }
    }
    const accountId = binding.accountId
    if (attemptedAccountIds.has(accountId)) {
      flowOk('MemorySync', '重登录自动开同步评估', startedAt, {
        outcome: 'skipped',
        reason: 'already_attempted'
      })
      return { outcome: 'skipped', reason: 'already_attempted' }
    }

    const syncPrefs = await getSyncPrefs()
    if (syncPrefs.enabled) {
      attemptedAccountIds.add(accountId)
      flowOk('MemorySync', '重登录自动开同步评估', startedAt, {
        outcome: 'skipped',
        reason: 'already_enabled'
      })
      return { outcome: 'skipped', reason: 'already_enabled' }
    }

    if (!(await isProActiveFromSnapshot())) {
      flowOk('MemorySync', '重登录自动开同步评估', startedAt, {
        outcome: 'skipped',
        reason: 'not_pro'
      })
      return { outcome: 'skipped', reason: 'not_pro' }
    }

    const privacyPrefs = await getPrivacyPrefs()
    if (!hasAckedCurrentPrivacyNotice(privacyPrefs)) {
      flowOk('MemorySync', '重登录自动开同步评估', startedAt, {
        outcome: 'skipped',
        reason: 'privacy_not_acked'
      })
      return { outcome: 'skipped', reason: 'privacy_not_acked' }
    }

    const migration = await summarizeLoginMigration(accountId)
    // 待迁移摘录 / 书签 / 迁资产残留 → 不绕 ADR-018
    if (migration.pending || migration.excerptCount > 0) {
      flowOk('MemorySync', '重登录自动开同步评估', startedAt, {
        outcome: 'skipped',
        reason: 'migration_pending',
        excerptCount: migration.excerptCount
      })
      return { outcome: 'skipped', reason: 'migration_pending' }
    }

    let localCount: number
    try {
      localCount = await deps.getLocalSyncableCount()
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      flowFail('MemorySync', '重登录自动开同步评估', startedAt, error)
      return { outcome: 'failed', error: message }
    }
    if (!Number.isFinite(localCount) || localCount < 0) {
      flowOk('MemorySync', '重登录自动开同步评估', startedAt, {
        outcome: 'skipped',
        reason: 'status_failed'
      })
      return { outcome: 'skipped', reason: 'status_failed' }
    }
    if (localCount > 0) {
      flowOk('MemorySync', '重登录自动开同步评估', startedAt, {
        outcome: 'skipped',
        reason: 'local_nonempty',
        localCount
      })
      return { outcome: 'skipped', reason: 'local_nonempty' }
    }

    // 门禁通过后再记 attempt，避免 transient 失败永久堵死
    attemptedAccountIds.add(accountId)
    const response = await deps.enqueueSetSyncEnabled(true)
    if (!response.ok) {
      // 允许同账号后续再试（例如远端状态暂未知）
      attemptedAccountIds.delete(accountId)
      const error = response.errorCode ?? 'SET_SYNC_ENABLED_FAILED'
      flowFail('MemorySync', '重登录自动开同步评估', startedAt, new Error(error))
      return { outcome: 'failed', error }
    }
    logger.info('MemorySync', '重登录后自动入队 SET_SYNC_ENABLED(true)', { accountId })
    flowOk('MemorySync', '重登录自动开同步评估', startedAt, { outcome: 'enqueued' })
    return { outcome: 'enqueued' }
  } catch (error) {
    flowFail('MemorySync', '重登录自动开同步评估', startedAt, error)
    return {
      outcome: 'failed',
      error: error instanceof Error ? error.message : String(error)
    }
  }
}
