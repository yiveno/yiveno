/**
 * 接收官网回传的 device handoff / 探测请求（正向接通）。
 * device 写入：不静默 absorb（ADR-018 门闸由 UI 处理）。
 * 反向接通 `YIVENO_WEBSITE_SESSION_REQUEST` 已删除。
 */

import { scheduleSilentMemoryEmbeddingMaintenance } from '@/application/memory/ensure-memory-embedding-maintenance'
import { ensureBackgroundBootstrapped } from '@/background/bootstrap-ready'
import { isExternallyConnectableOrigin } from '@/core/extension/externally-connectable-origins'
import {
  ExternalAuthHandoffMessageSchema,
  type ExternalAuthHandoffResponse
} from '@/core/identity/external-auth-handoff'
import { clearAllAccountScopedCaches } from '@/application/auth/account-scoped-cache-registry'
import { applyIncomingDeviceSession } from '@/infrastructure/auth/apply-incoming-device-session'
import { enqueueAccountSessionMutation } from '@/infrastructure/auth/account-session-mutation-queue'
import { deviceSessionFromRegisterData } from '@/infrastructure/auth/device-register-api-client'
import { getOrCreateExtensionInstallId } from '@/infrastructure/auth/extension-install-id'
import { registerExtensionUninstallRevoke } from '@/infrastructure/auth/extension-uninstall-url'
import {
  getExtensionApiBaseUrl,
  probeDeviceSessionAlive
} from '@/infrastructure/auth/device-session-revalidate'
import {
  clearDeviceSession,
  getDeviceSession
} from '@/infrastructure/identity/device-session-service'
import {
  clearAccountBinding,
  getAccountBinding
} from '@/infrastructure/identity/local-profile-service'
import { maskDeviceTokenForLog } from '@/core/identity/device-session'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'
import { YIVENO_AUTH_DEVICE_HANDOFF, YIVENO_EXTENSION_AUTH_STATUS_PROBE } from '@yiveno/types'

let listenerRegistered = false

/** IDB / embedding 维护前须等 bootstrap（SW 禁止动态 import）。 */
async function ensureBootstrapReady(): Promise<void> {
  await ensureBackgroundBootstrapped()
}

/**
 * 应用官网 Connect 回传的 device token。
 * 写入 `yiveno:device_session` + AccountBinding；UI 经 watchAuthSessionStorage 刷新并弹迁移门闸。
 * 同账号：只覆盖 token，不改 binding（幂等、不重弹门）。
 * 不同账号：拒绝覆盖（官网侧亦会 STATUS_PROBE 拦下）。
 */
export async function applyExternalAuthDeviceHandoff(
  message: unknown
): Promise<ExternalAuthHandoffResponse> {
  // 与退出 / device_invalid 共用串行队列：后到等待先到完成后再按最新状态判定
  return enqueueAccountSessionMutation(() => applyExternalAuthDeviceHandoffUnlocked(message))
}

async function applyExternalAuthDeviceHandoffUnlocked(
  message: unknown
): Promise<ExternalAuthHandoffResponse> {
  const startedAt = flowStart('Auth', '官网 device handoff')
  const parsed = ExternalAuthHandoffMessageSchema.safeParse(message)
  if (!parsed.success || parsed.data.type !== YIVENO_AUTH_DEVICE_HANDOFF) {
    flowFail('Auth', '官网 device handoff', startedAt, new Error('invalid_handoff_payload'))
    return { ok: false, error: 'invalid_handoff_payload' }
  }

  try {
    const { uninstallRevokeToken, ...registerFields } = parsed.data.payload
    const incomingUserId = registerFields.userId

    const existingDevice = await getDeviceSession()
    const existingBinding = await getAccountBinding()
    // 残留死票：403 anonymous_not_allowed / 401 device_token_unauthorized 同等 invalid，允许换号覆盖
    let existingUserId = existingDevice?.userId?.trim() || existingBinding?.accountId?.trim() || ''
    if (existingDevice?.deviceToken && existingUserId) {
      const existingProbe = await probeDeviceSessionAlive(existingDevice.deviceToken)
      if (
        existingProbe.kind === 'invalid' &&
        (existingProbe.reason === 'anonymous_not_allowed' ||
          existingProbe.reason === 'device_token_unauthorized')
      ) {
        logger.info('Auth', 'device handoff 覆盖残留死票会话', {
          existingUserId,
          incomingUserId,
          reason: existingProbe.reason
        })
        existingUserId = ''
      }
    }

    if (existingUserId && existingUserId !== incomingUserId) {
      logger.warn('Auth', 'device handoff 拒绝覆盖其它账号', {
        existingUserId,
        incomingUserId
      })
      flowFail('Auth', '官网 device handoff', startedAt, new Error('account_mismatch'), {
        existingUserId,
        incomingUserId
      })
      return { ok: false, error: 'account_mismatch' }
    }

    const sameAccount = Boolean(existingUserId && existingUserId === incomingUserId)
    const deviceSession = deviceSessionFromRegisterData({
      deviceToken: registerFields.deviceToken,
      deviceId: registerFields.deviceId,
      userId: registerFields.userId,
      email: registerFields.email ?? null,
      displayName: registerFields.displayName ?? null,
      avatarUrl: registerFields.avatarUrl ?? null
    })
    // 落盘前用扩展当前 API 基址验令牌；仅 alive 放行；invalid/uncertain 均拒（不写半残）
    const alive = await probeDeviceSessionAlive(registerFields.deviceToken)
    if (alive.kind !== 'alive') {
      flowFail('Auth', '官网 device handoff', startedAt, new Error('device_token_rejected'), {
        reason: alive.reason,
        deviceId: registerFields.deviceId,
        tokenProbe: alive.kind
      })
      return { ok: false, error: 'device_token_rejected' }
    }
    // 与 claim 共用 applyIncomingDeviceSession（setDevice → clearAuth → binding? → markValidated）
    await applyIncomingDeviceSession({
      deviceSession,
      ...(sameAccount ? {} : { bindAccountId: incomingUserId }),
      clearAccountScopedCaches: clearAllAccountScopedCaches
    })
    // 官网 8s 超时回滚竞态：落盘后再验一次；已 revoke 则撤回刚写会话，拒收死票
    const stillAlive = await probeDeviceSessionAlive(registerFields.deviceToken)
    if (stillAlive.kind === 'invalid') {
      logger.warn('Auth', 'device handoff 落盘后令牌已失效（疑官网超时回滚），撤回会话', {
        reason: stillAlive.reason,
        deviceId: registerFields.deviceId,
        sameAccount
      })
      try {
        await clearDeviceSession()
        // sameAccount 亦清 binding，避免 device 空 + binding 残留半残
        await clearAccountBinding()
      } catch (rollbackError) {
        logger.warn('Auth', '撤回已失效 handoff 会话失败', rollbackError)
      }
      flowFail('Auth', '官网 device handoff', startedAt, new Error('device_token_rejected'), {
        reason: stillAlive.reason,
        deviceId: registerFields.deviceId,
        tokenProbe: 'post_write_invalid'
      })
      return { ok: false, error: 'device_token_rejected' }
    }
    if (stillAlive.kind === 'uncertain') {
      logger.warn('Auth', 'device handoff 落盘后验票 uncertain，撤回会话不放行', {
        reason: stillAlive.reason,
        deviceId: registerFields.deviceId
      })
      try {
        await clearDeviceSession()
        await clearAccountBinding()
      } catch (rollbackError) {
        logger.warn('Auth', '撤回 uncertain handoff 会话失败', rollbackError)
      }
      flowFail('Auth', '官网 device handoff', startedAt, new Error('device_token_rejected'), {
        reason: stillAlive.reason,
        deviceId: registerFields.deviceId,
        tokenProbe: 'post_write_uncertain'
      })
      return { ok: false, error: 'device_token_rejected' }
    }

    // 无条件登记：有票写票；null/空则清旧票并保留无 token 反馈 URL（Worker KV 失败时勿残留旧票）
    try {
      await registerExtensionUninstallRevoke(uninstallRevokeToken ?? null)
    } catch (error) {
      logger.warn('Auth', '官网 handoff 卸载 revoke 登记失败（不阻断）', error)
    }

    if (!sameAccount) {
      // ADR-018：禁止静默 absorb；门闸由 Settings / Side Panel 在 binding 变更后弹
      void ensureBootstrapReady()
        .then(() => {
          scheduleSilentMemoryEmbeddingMaintenance('auth_handoff', 800)
          flowOk('Auth', '官网 device handoff embedding 调度', startedAt, {
            userId: incomingUserId
          })
        })
        .catch(error => {
          flowFail('Auth', '官网 device handoff embedding 调度', startedAt, error, {
            userId: incomingUserId
          })
        })
    }

    flowOk('Auth', '官网 device handoff', startedAt, {
      userId: incomingUserId,
      deviceId: registerFields.deviceId,
      tokenSuffix: maskDeviceTokenForLog(registerFields.deviceToken),
      sameAccount,
      absorbDeferred: false,
      loginMigrationPendingUi: !sameAccount,
      tokenProbe: alive.kind
    })
    return { ok: true }
  } catch (error) {
    flowFail('Auth', '官网 device handoff', startedAt, error)
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'handoff_failed'
    }
  }
}

/**
 * 官网询问：本机扩展是否已有登录态（只读；不改存储）。
 * 优先 device session；迁移窗回退旧 auth_session。
 */
export async function applyExtensionAuthStatusProbe(
  message: unknown
): Promise<ExternalAuthHandoffResponse> {
  const parsed = ExternalAuthHandoffMessageSchema.safeParse(message)
  if (!parsed.success || parsed.data.type !== YIVENO_EXTENSION_AUTH_STATUS_PROBE) {
    return { ok: false, error: 'invalid_status_probe' }
  }
  try {
    const apiBaseUrl = getExtensionApiBaseUrl()
    const installId = await getOrCreateExtensionInstallId()
    const device = await getDeviceSession()
    if (device?.userId?.trim()) {
      // 401 device_token_unauthorized / 403 anonymous_not_allowed → 对外未登录（防官网假 same_account）
      const probe = await probeDeviceSessionAlive(device.deviceToken)
      if (probe.kind === 'invalid') {
        return { ok: true, signedIn: false, apiBaseUrl, installId }
      }
      return {
        ok: true,
        signedIn: true,
        userId: device.userId.trim(),
        apiBaseUrl,
        installId,
        deviceId: device.deviceId,
        ...(device.email?.trim() ? { email: device.email.trim() } : {}),
        ...(device.displayName?.trim() ? { displayName: device.displayName.trim() } : {})
      }
    }
    return { ok: true, signedIn: false, apiBaseUrl, installId }
  } catch (error) {
    logger.warn('Auth', '扩展登录态探测失败', error)
    return { ok: false, error: 'status_probe_failed' }
  }
}

/** 按 type 分发官网 external 消息。 */
export async function applyExternalAuthHandoff(
  message: unknown
): Promise<ExternalAuthHandoffResponse> {
  const parsed = ExternalAuthHandoffMessageSchema.safeParse(message)
  if (!parsed.success) {
    return { ok: false, error: 'invalid_handoff_payload' }
  }
  if (parsed.data.type === YIVENO_EXTENSION_AUTH_STATUS_PROBE) {
    return applyExtensionAuthStatusProbe(message)
  }
  return applyExternalAuthDeviceHandoff(message)
}

/** 注册 chrome.runtime.onMessageExternal。 */
export function registerExternalAuthHandoffListener(): void {
  if (listenerRegistered) {
    return
  }
  listenerRegistered = true

  chrome.runtime.onMessageExternal.addListener((message, sender, sendResponse) => {
    if (!isExternallyConnectableOrigin(sender.url)) {
      logger.warn('Auth', '拒绝非官网来源的 external 消息', {
        url: sender.url ?? null
      })
      sendResponse({ ok: false, error: 'forbidden_origin' })
      return false
    }

    void applyExternalAuthHandoff(message).then(sendResponse)
    return true
  })
}

/** 当前是否已挂上 external handoff 监听（测试 / 诊断用）。 */
export function isExternalAuthHandoffListenerRegistered(): boolean {
  return listenerRegistered
}

/** 测试用：重置监听器注册状态（不调用 Chrome remove，需配合 mock）。 */
export function resetExternalAuthHandoffListenerForTests(): void {
  listenerRegistered = false
}
