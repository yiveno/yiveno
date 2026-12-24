/**
 * 账户登录与云同步 Background 编排（Phase C 铺路）。
 * 登录主路径：打开官网 → external handoff 写入 session（扩展不做 OAuth）。
 */

import { clearAccountVaultOnSignOut } from '@/application/identity/clear-account-vault-on-sign-out'
import { purgeDeviceLocalVault } from '@/application/identity/purge-device-local-vault'
import { requestTrialTokenForCloudNeed } from '@/application/auth/request-trial-token-for-cloud'
import type {
  AuthSignInResponse,
  AuthSignOutMode,
  AuthSignOutResponse,
  EnsureTrialTokenBackgroundResponse,
  GetAuthStateResponse,
  RefreshAuthProfileResponse
} from '@/core/messaging/account-sync-messages'
import { bumpSessionEpoch } from '@/core/identity/session-epoch'
import {
  captureAccountSessionContext,
  shouldDiscardStaleEpochWrite,
  shouldDiscardStaleSessionWrite
} from '@/infrastructure/auth/session-epoch-guard'
import { shouldRevalidateAuthSession } from '@/infrastructure/auth/auth-validation-timestamp'
import { ensureDeviceSessionReady } from '@/infrastructure/auth/ensure-device-session-ready'
import { resolveAccountContext } from '@/infrastructure/data-service/account-context-service'
import { AccountContextHttpError } from '@/infrastructure/data-service/account-context-api-client'
import {
  clearTurnstileCaptchaRetryNeeded,
  isTurnstileCaptchaRetryNeeded
} from '@/infrastructure/auth/turnstile-token-provider'
import { getTurnstileCaptchaState } from '@/infrastructure/identity/turnstile-captcha-state-service'
import { TURNSTILE_CAPTCHA_BACKGROUND_COOLDOWN_MS } from '@/core/identity/turnstile-captcha-state'
import { fetchAccountPreferredName } from '@/infrastructure/identity/account-profile-api-client'
import { getDeviceSession } from '@/infrastructure/identity/device-session-service'
import { getTrialTokenSession } from '@/infrastructure/identity/trial-token-session-service'
import { getAccountBinding } from '@/infrastructure/identity/local-profile-service'
import { getSyncPrefs } from '@/infrastructure/identity/sync-prefs-service'
import { clearSubscriptionSnapshot } from '@/infrastructure/identity/subscription-service'
import {
  getPreferredNameSnapshot,
  setPreferredNameSnapshot
} from '@/infrastructure/data-service/account-context-service'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'
import { getWebsiteBaseUrl, openWebsiteLoginPage } from '@/infrastructure/browser/website-page'
import {
  finalizeDeviceLocalVaultPurge,
  finishSignOutSession,
  flushAccountExcerptsToCloud
} from '@/background/handlers/account-sync-shared'
import { enqueueAccountSessionMutation } from '@/infrastructure/auth/account-session-mutation-queue'

export async function handleAuthSignIn(): Promise<AuthSignInResponse> {
  const startedAt = flowStart('Auth', 'AUTH_SIGN_IN（打开官网）')
  try {
    const loginUrl = new URL('/login', getWebsiteBaseUrl())
    loginUrl.searchParams.set('connect_extension', '1')
    loginUrl.searchParams.set('extension_id', chrome.runtime.id)

    await openWebsiteLoginPage(loginUrl.toString())
    flowOk('Auth', 'AUTH_SIGN_IN（打开官网）', startedAt, {
      website: getWebsiteBaseUrl()
    })
    return { ok: true, openedWebsite: true }
  } catch (error) {
    flowFail('Auth', 'AUTH_SIGN_IN（打开官网）', startedAt, error)
    return {
      ok: false,
      errorCode: 'AUTH_SIGN_IN_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

export type AuthSignOutOptions = {
  /** true = 旧口径 A 删摘录；默认 false = 全量回迁 */
  deleteLocalExcerpts?: boolean
}

/**
 * 结束登录态：按 mode 处理账号桶后清 session / binding，并关闭同步开关。
 * 与 handoff / device_invalid 共用会话变更串行队列，避免并发双退。
 */
export async function handleAuthSignOut(
  mode: AuthSignOutMode,
  options: AuthSignOutOptions = {}
): Promise<AuthSignOutResponse> {
  return enqueueAccountSessionMutation(() => handleAuthSignOutUnlocked(mode, options))
}

async function handleAuthSignOutUnlocked(
  mode: AuthSignOutMode,
  options: AuthSignOutOptions = {}
): Promise<AuthSignOutResponse> {
  const deleteLocalExcerpts = options.deleteLocalExcerpts === true
  const startedAt = flowStart('Auth', 'AUTH_SIGN_OUT', { mode, deleteLocalExcerpts })
  try {
    const binding = await getAccountBinding()
    let clearedCount = 0
    let syncedCount = 0
    let releasedToLocalCount = 0
    const remapOptions = { deleteLocalExcerpts }
    /** 清库 / 缓存清理半毁：仍须走完 finish，再向上报失败 */
    let vaultPurgeError: unknown = null

    if (!binding) {
      if (mode === 'clear_local') {
        // 无 binding 仍须清本机桶（localProfile / 孤儿），禁止假报 ok 跳过清库
        bumpSessionEpoch('sign_out')
        try {
          const purged = await purgeDeviceLocalVault()
          clearedCount = purged.clearedItemCount
          await finalizeDeviceLocalVaultPurge()
        } catch (error) {
          vaultPurgeError = error
          logger.warn('Auth', 'AUTH_SIGN_OUT 无 binding clear_local 清库半毁（仍 finish）', error)
        }
        try {
          await finishSignOutSession({ epochAlreadyBumped: true })
        } catch (error) {
          vaultPurgeError = vaultPurgeError ?? error
          logger.warn('Auth', 'AUTH_SIGN_OUT finish 失败（无 binding）', error)
        }
      } else {
        // keep / flush：无 binding 仅清残留会话缓存
        try {
          await finishSignOutSession()
        } catch (error) {
          vaultPurgeError = error
          logger.warn('Auth', 'AUTH_SIGN_OUT finish 失败（无 binding）', error)
        }
      }
      if (vaultPurgeError) {
        flowFail('Auth', 'AUTH_SIGN_OUT', startedAt, vaultPurgeError)
        return {
          ok: false,
          errorCode: 'AUTH_SIGN_OUT_FAILED',
          ...(vaultPurgeError instanceof Error ? { error: vaultPurgeError.message } : {})
        }
      }
      flowOk('Auth', 'AUTH_SIGN_OUT', startedAt, {
        mode,
        clearedCount,
        syncedCount: 0,
        releasedToLocalCount: 0,
        signedIn: false
      })
      return {
        ok: true,
        mode,
        clearedCount,
        syncedCount: 0,
        releasedToLocalCount: 0
      }
    }

    if (mode === 'flush_then_keep') {
      try {
        syncedCount = await flushAccountExcerptsToCloud(binding.accountId)
      } catch (error) {
        const code =
          error instanceof Error && error.message === 'SYNC_NOT_AUTHENTICATED'
            ? 'SYNC_NOT_AUTHENTICATED'
            : 'SYNC_REPLACE_LOCAL_FAILED'
        flowFail('Auth', 'AUTH_SIGN_OUT', startedAt, error)
        return {
          ok: false,
          errorCode: code,
          flushFailed: true,
          ...(error instanceof Error ? { error: error.message } : {})
        }
      }
      // flush 通过后、remap 前 bump，拦截在途写回；finish 不再二次 bump
      bumpSessionEpoch('sign_out')
      {
        const cleared = await clearAccountVaultOnSignOut(binding.accountId, remapOptions)
        clearedCount = cleared.clearedCount
        releasedToLocalCount = cleared.remappedBookmarks + cleared.remappedExcerpts
      }
    } else if (mode === 'keep_local') {
      bumpSessionEpoch('sign_out')
      {
        const cleared = await clearAccountVaultOnSignOut(binding.accountId, remapOptions)
        clearedCount = cleared.clearedCount
        releasedToLocalCount = cleared.remappedBookmarks + cleared.remappedExcerpts
      }
    } else if (mode === 'clear_local') {
      bumpSessionEpoch('sign_out')
      // 用户主动退出：整机清账号桶 + localProfile + 孤儿桶，再断 session
      try {
        const purged = await purgeDeviceLocalVault()
        clearedCount = purged.clearedItemCount
        await finalizeDeviceLocalVaultPurge()
      } catch (error) {
        vaultPurgeError = error
        logger.warn('Auth', 'AUTH_SIGN_OUT clear_local 清库半毁（仍 finish）', error)
      }
    }

    try {
      await finishSignOutSession({ epochAlreadyBumped: true })
    } catch (error) {
      vaultPurgeError = vaultPurgeError ?? error
      logger.warn('Auth', 'AUTH_SIGN_OUT finish 失败', error)
    }
    if (vaultPurgeError) {
      flowFail('Auth', 'AUTH_SIGN_OUT', startedAt, vaultPurgeError)
      return {
        ok: false,
        errorCode: 'AUTH_SIGN_OUT_FAILED',
        ...(vaultPurgeError instanceof Error ? { error: vaultPurgeError.message } : {})
      }
    }
    flowOk('Auth', 'AUTH_SIGN_OUT', startedAt, {
      mode,
      clearedCount,
      syncedCount,
      releasedToLocalCount
    })
    return { ok: true, mode, clearedCount, syncedCount, releasedToLocalCount }
  } catch (error) {
    flowFail('Auth', 'AUTH_SIGN_OUT', startedAt, error)
    return {
      ok: false,
      errorCode: 'AUTH_SIGN_OUT_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/**
 * GET_AUTH_STATE — ensure device 会话 → 经 account.context 校验（共用 single-flight）。
 * 节流与 uncertain 语义不变；过期刷新不再 subscription + context 双发。
 */
export async function handleGetAuthState(): Promise<GetAuthStateResponse> {
  const startedAt = flowStart('Auth', 'GET_AUTH_STATE')
  try {
    await ensureDeviceSessionReady()
    const [binding, syncPrefs, deviceSession] = await Promise.all([
      getAccountBinding(),
      getSyncPrefs(),
      getDeviceSession()
    ])
    /** 本次 revalidate 结果；无 binding/session 时不拉。 */
    let authRevalidateStatus: 'skipped' | 'valid' | 'invalid' | 'uncertain' | 'none' = 'none'

    if (binding && deviceSession) {
      // 5 分钟节流；显式生命周期（登录/接通/退出/撤销）另走 force 路径
      if (!(await shouldRevalidateAuthSession())) {
        authRevalidateStatus = 'skipped'
      } else {
        try {
          // 重校验必须 force 发网：禁止 ResourceCoordinator 在 stale_ok（5m~7d）软窗短路却标 valid
          const resolved = await resolveAccountContext({
            force: true,
            forceReason: 'sensitive_gate_check',
            authRevalidate: true,
            hasVisibleSubscriber: false
          })
          authRevalidateStatus = resolved.networked ? 'valid' : 'uncertain'
        } catch (error) {
          const isInvalid =
            error instanceof AccountContextHttpError &&
            (error.status === 401 ||
              (error.status === 403 && error.code === 'anonymous_not_allowed'))
          if (isInvalid) {
            authRevalidateStatus = 'invalid'
            // context 侧已 await 整包回迁；若会话仍在（被 handoff 替换）则继续 signedIn
            const stillAfterInvalid = await getAccountBinding()
            const deviceAfterInvalid = await getDeviceSession()
            if (!stillAfterInvalid || !deviceAfterInvalid) {
              flowOk('Auth', 'GET_AUTH_STATE', startedAt, {
                signedIn: false,
                reason: 'device_revalidate_invalid',
                detail:
                  error instanceof AccountContextHttpError
                    ? error.code
                    : 'device_token_unauthorized',
                remappedVault: true
              })
              return {
                ok: true,
                signedIn: false,
                binding: null,
                syncPrefs: await getSyncPrefs()
              }
            }
            // 会话已换新：继续走下方正常 signedIn 路径
          } else {
            // 网络不确定：不清登录态
            authRevalidateStatus = 'uncertain'
            logger.warn('Auth', 'GET_AUTH_STATE context 校验不确定，保留登录态', {
              error: error instanceof Error ? error.message : String(error)
            })
          }
        }
      }
    }

    const stillBound = await getAccountBinding()
    const latestDevice = await getDeviceSession()
    const hasCredential = Boolean(latestDevice)

    // 被动 GET_AUTH_STATE 不再扇出订阅刷新；消费者走 GET_SUBSCRIPTION_STATUS / 本机快照
    if (!stillBound || !hasCredential) {
      await clearSubscriptionSnapshot()
    }

    const signedIn = Boolean(stillBound && hasCredential)
    if (signedIn) {
      await clearTurnstileCaptchaRetryNeeded()
    }

    const profileEmail = latestDevice?.email
    const profileAvatar = latestDevice?.avatarUrl
    const profileName = latestDevice?.displayName
    let cachedPreferredName = ''
    try {
      cachedPreferredName = (await getPreferredNameSnapshot()).trim()
    } catch (error) {
      logger.warn('Auth', 'GET_AUTH_STATE 读称呼信封失败（不挡身份）', error)
    }
    const captchaRetry = !signedIn && (await isTurnstileCaptchaRetryNeeded())
    const trialSession = await getTrialTokenSession()
    const hasInstallTrialToken = Boolean(trialSession?.trialToken)
    const trialTokenPending = !signedIn && !hasInstallTrialToken

    let turnstileCaptchaFailureReason: 'timeout' | 'unreachable' | undefined
    let turnstileCaptchaRetryAt: string | undefined
    if (captchaRetry) {
      const captchaState = await getTurnstileCaptchaState()
      turnstileCaptchaFailureReason = captchaState?.reason ?? 'unreachable'
      const failedAtMs = captchaState ? Date.parse(captchaState.lastFailedAt) : Number.NaN
      if (Number.isFinite(failedAtMs)) {
        turnstileCaptchaRetryAt = new Date(
          failedAtMs + TURNSTILE_CAPTCHA_BACKGROUND_COOLDOWN_MS
        ).toISOString()
      }
    }

    flowOk('Auth', 'GET_AUTH_STATE', startedAt, {
      signedIn,
      syncEnabled: syncPrefs.enabled,
      hasAvatar: Boolean(profileAvatar),
      hasInstallTrialToken,
      turnstileCaptchaRetryNeeded: captchaRetry,
      turnstileCaptchaFailureReason,
      turnstileCaptchaRetryAt,
      trialTokenPending,
      credential: latestDevice ? 'device' : 'none',
      authRevalidateStatus
    })
    return {
      ok: true,
      signedIn,
      binding: stillBound,
      syncPrefs: stillBound ? syncPrefs : await getSyncPrefs(),
      ...(profileEmail ? { email: profileEmail } : {}),
      ...(profileAvatar ? { avatarUrl: profileAvatar } : {}),
      ...(profileName ? { displayName: profileName } : {}),
      ...(cachedPreferredName ? { preferredName: cachedPreferredName } : {}),
      ...(hasInstallTrialToken ? { hasInstallTrialToken: true } : {}),
      ...(captchaRetry ? { turnstileCaptchaRetryNeeded: true } : {}),
      ...(turnstileCaptchaFailureReason ? { turnstileCaptchaFailureReason } : {}),
      ...(turnstileCaptchaRetryAt ? { turnstileCaptchaRetryAt } : {}),
      ...(trialTokenPending ? { trialTokenPending: true } : {})
    }
  } catch (error) {
    flowFail('Auth', 'GET_AUTH_STATE', startedAt, error)
    return {
      ok: false,
      errorCode: 'AUTH_STATE_READ_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/**
 * ENSURE_TRIAL_TOKEN_BACKGROUND — Side Panel 准备阶段补触发试用令牌。
 * fire-and-forget：不 await 建成；冷却由 Turnstile provider 把关。
 */
export function handleEnsureTrialTokenBackground(): EnsureTrialTokenBackgroundResponse {
  const startedAt = flowStart('Auth', 'ENSURE_TRIAL_TOKEN_BACKGROUND')
  requestTrialTokenForCloudNeed('sidepanel_preparation')
  flowOk('Auth', 'ENSURE_TRIAL_TOKEN_BACKGROUND', startedAt, { outcome: 'triggered' })
  return { ok: true }
}

/**
 * REFRESH_AUTH_PROFILE — 用 Worker 称呼 + 本机 device 会话字段自愈。
 * UI 已不再调用；保留消息入口供调试 / 显式自愈。写回前 epoch + userId 核对，只改 preferredName。
 */
export async function handleRefreshAuthProfile(): Promise<RefreshAuthProfileResponse> {
  const startedAt = flowStart('Auth', 'REFRESH_AUTH_PROFILE')
  try {
    const sessionCtx = await captureAccountSessionContext()
    const [binding, device] = await Promise.all([getAccountBinding(), getDeviceSession()])
    if (!binding || !device?.deviceToken) {
      return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
    }
    if (sessionCtx.accountId !== binding.accountId || sessionCtx.accountId !== device.userId) {
      return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
    }

    let preferredName = ''
    try {
      preferredName = (await getPreferredNameSnapshot()).trim()
    } catch {
      preferredName = ''
    }
    try {
      preferredName = await fetchAccountPreferredName(device.deviceToken)
      let cached = ''
      try {
        cached = (await getPreferredNameSnapshot()).trim()
      } catch {
        cached = ''
      }
      if (preferredName !== cached) {
        if (await shouldDiscardStaleSessionWrite('refresh_auth_profile', sessionCtx)) {
          flowOk('Auth', 'REFRESH_AUTH_PROFILE', startedAt, { discarded: true })
          return {
            ok: true,
            ...(device.email ? { email: device.email } : {}),
            ...(device.avatarUrl ? { avatarUrl: device.avatarUrl } : {}),
            ...(device.displayName ? { displayName: device.displayName } : {}),
            ...(cached ? { preferredName: cached } : {})
          }
        }
        const latest = await getDeviceSession()
        if (!latest || latest.userId !== sessionCtx.accountId) {
          flowOk('Auth', 'REFRESH_AUTH_PROFILE', startedAt, {
            discarded: true,
            reason: 'user_mismatch'
          })
          return {
            ok: true,
            ...(device.email ? { email: device.email } : {}),
            ...(device.avatarUrl ? { avatarUrl: device.avatarUrl } : {}),
            ...(device.displayName ? { displayName: device.displayName } : {}),
            ...(cached ? { preferredName: cached } : {})
          }
        }
        if (shouldDiscardStaleEpochWrite('refresh_auth_profile_pre_write', sessionCtx.epoch)) {
          flowOk('Auth', 'REFRESH_AUTH_PROFILE', startedAt, { discarded: true, reason: 'epoch' })
          return {
            ok: true,
            ...(device.email ? { email: device.email } : {}),
            ...(device.avatarUrl ? { avatarUrl: device.avatarUrl } : {}),
            ...(device.displayName ? { displayName: device.displayName } : {}),
            ...(cached ? { preferredName: cached } : {})
          }
        }
        // 称呼写入独立信封，不回写 device_session
        await setPreferredNameSnapshot(preferredName)
      }
    } catch (error) {
      logger.warn('Auth', 'REFRESH_AUTH_PROFILE 拉称呼失败（仍返回本机资料）', error)
    }

    flowOk('Auth', 'REFRESH_AUTH_PROFILE', startedAt, {
      hasAvatar: Boolean(device.avatarUrl),
      hasDisplayName: Boolean(device.displayName),
      hasPreferredName: preferredName.length > 0
    })
    return {
      ok: true,
      ...(device.email ? { email: device.email } : {}),
      ...(device.avatarUrl ? { avatarUrl: device.avatarUrl } : {}),
      ...(device.displayName ? { displayName: device.displayName } : {}),
      ...(preferredName ? { preferredName } : {})
    }
  } catch (error) {
    flowFail('Auth', 'REFRESH_AUTH_PROFILE', startedAt, error)
    return {
      ok: false,
      errorCode: 'AUTH_PROFILE_REFRESH_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/** GET_SYNC_STATUS；`includeRemote: false` 跳过云端 status（本机零网络）。 */
