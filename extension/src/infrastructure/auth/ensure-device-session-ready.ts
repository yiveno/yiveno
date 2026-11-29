/**
 * SW 启动 / GET_AUTH_STATE / 云端需求：确保设备会话就绪。
 * 顺序：已有 device → 跳过；有旧 auth → migrate；
 * active（createAnonymous:true）且皆无 → ensure anonymous（fail-open）；
 * passive（createAnonymous:false）且皆无 → 返回 device:null，不打开 Turnstile。
 */

import type { DeviceSession } from '@/core/identity/device-session'
import { ensureAnonymousDeviceSession } from '@/infrastructure/auth/ensure-anonymous-device-session'
import { migrateAuthSessionToDeviceIfNeeded } from '@/infrastructure/auth/migrate-auth-to-device-session'
import { getDeviceSession } from '@/infrastructure/identity/device-session-service'
import { logger } from '@/infrastructure/logging/logger'

export type EnsureDeviceSessionReadyOptions = {
  /**
   * true：无凭证时创建匿名会话（可开 Turnstile）。
   * false：只读已有 device + legacy migrate，绝不创建匿名会话。
   */
  createAnonymous: boolean
}

export type EnsureDeviceSessionReadyResult = {
  device: DeviceSession | null
  /** 迁移或匿名流程的备注（日志用） */
  note: string
}

/** 按 createAnonymous 分轨 single-flight，避免 passive/active 互相吞并。 */
const ensureInflightByMode = new Map<boolean, Promise<EnsureDeviceSessionReadyResult>>()

async function runEnsureDeviceSessionReady(
  options: EnsureDeviceSessionReadyOptions
): Promise<EnsureDeviceSessionReadyResult> {
  const existing = await getDeviceSession()
  if (existing) {
    return { device: existing, note: 'already_device' }
  }

  const migrated = await migrateAuthSessionToDeviceIfNeeded()
  if (migrated.status === 'migrated' || migrated.status === 'already_device') {
    return { device: migrated.session, note: migrated.status }
  }
  if (migrated.status === 'failed') {
    // 旧会话仍在；调用方走 legacy 路径
    return { device: null, note: `migrate_failed:${migrated.error}` }
  }

  if (!options.createAnonymous) {
    // passive：无凭证也不创建匿名 / 不开 Turnstile
    return { device: null, note: 'no_anonymous_passive' }
  }

  // active：无旧键 → 匿名 ensure（fail-open）
  const anon = await ensureAnonymousDeviceSession()
  if (anon.status === 'created' || anon.status === 'already') {
    return { device: anon.session, note: anon.status }
  }
  if (anon.status === 'skipped_has_legacy') {
    return { device: null, note: 'skipped_has_legacy' }
  }
  logger.info('Auth', 'ensure device session：匿名 fail-open', { error: anon.error })
  return { device: null, note: `anon_failed:${anon.error}` }
}

/**
 * 幂等 + 分模式 single-flight：同 createAnonymous 并发共用一次 ensure。
 */
export async function ensureDeviceSessionReady(
  options: EnsureDeviceSessionReadyOptions
): Promise<EnsureDeviceSessionReadyResult> {
  const mode = options.createAnonymous
  const existing = ensureInflightByMode.get(mode)
  if (existing) {
    return existing
  }
  const promise = runEnsureDeviceSessionReady(options).finally(() => {
    ensureInflightByMode.delete(mode)
  })
  ensureInflightByMode.set(mode, promise)
  return promise
}
