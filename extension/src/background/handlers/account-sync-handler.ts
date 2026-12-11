/**
 * 账户登录与云同步 Background 编排（Phase C 铺路）。
 * 登录主路径：打开官网 → external handoff 写入 session（扩展不做 OAuth）。
 */

import { z } from 'zod'

import {
  clearAccountVaultOnSignOut,
  remapAccountVaultToLocalProfile
} from '@/application/identity/clear-account-vault-on-sign-out'
import { remapLocalProfileToAccountIfNoPendingExcerpts } from '@/application/identity/login-migration'
import { purgeOwnerLocalData } from '@/application/identity/purge-owner-local-data'
import { invalidateBookmarkSyncAlignmentCache } from '@/application/memory/bookmark-sync-alignment-cache'
import type { MemoryItem } from '@/core/memory/memory-item'
import { filterCloudSyncableMemoryItems } from '@/core/memory/memory-item-type'
import { mergeMemoryItemsByUpdatedAt } from '@/core/memory/merge-memory-items-by-updated-at'
import { selectMemoryItemsToPush } from '@/core/memory/select-memory-items-to-push'
import { requestAnonymousSessionForCloudNeed } from '@/application/auth/request-anonymous-session-for-cloud'
import { refreshPreferredNameCacheQuietly } from '@/background/handlers/account-preferred-name-handlers'
import type {
  AccountSyncErrorCode,
  AuthConnectWebsiteResponse,
  AuthSignInResponse,
  AuthSignOutMode,
  AuthSignOutResponse,
  BindRequestCodeResponse,
  BindVerifyCodeResponse,
  ConvertAnonymousAccountResponse,
  EnsureAnonymousSessionBackgroundResponse,
  GetAuthStateResponse,
  ProbeWebsiteSignedInResponse,
  GetSyncStatusResponse,
  RefreshAuthProfileResponse,
  RunIncrementalMemorySyncResponse,
  SetSyncEnabledResponse,
  SetMcpReadOnlyResponse,
  SyncReplaceWithLocalResponse,
  SyncReplaceWithRemoteResponse
} from '@/core/messaging/account-sync-messages'
import { readBrowserOnline } from '@/infrastructure/browser/browser-online'
import { putMcpReadOnlyRemote } from '@/infrastructure/mcp/mcp-api-client'
import {
  clearAuthValidationTimestamp,
  revalidateAuthSession
} from '@/infrastructure/auth/auth-session-revalidate'
import { revalidateDeviceSession } from '@/infrastructure/auth/device-session-revalidate'
import { ensureDeviceSessionReady } from '@/infrastructure/auth/ensure-device-session-ready'
import {
  clearAnonymousCaptchaRetryNeeded,
  getTurnstileToken,
  isAnonymousCaptchaRetryNeeded
} from '@/infrastructure/auth/turnstile-token-provider'
import { getAnonymousCaptchaState } from '@/infrastructure/identity/anonymous-captcha-state-service'
import { ANONYMOUS_CAPTCHA_BACKGROUND_COOLDOWN_MS } from '@/core/identity/pending-anonymous-session'
import {
  clearExtensionUninstallRevoke,
  registerExtensionUninstallRevoke
} from '@/infrastructure/auth/extension-uninstall-url'
import { probeWebsiteSignedIn } from '@/infrastructure/auth/website-auth-probe'
import { readWebsiteAuthUiState } from '@/infrastructure/auth/website-auth-ui-storage'
import {
  buildPassiveConnectPairKey,
  readPassiveWebsiteConnectAttempt,
  shouldSkipPassiveConnectAttempt,
  writePassiveWebsiteConnectAttempt
} from '@/infrastructure/auth/passive-website-connect-state'
import { writeSignOutRemapNotice } from '@/infrastructure/storage/sign-out-remap-notice-storage'
import { refreshAuthProfileFields } from '@/infrastructure/auth/extension-oauth'
import {
  clearAuthSession,
  getAuthSession,
  setAuthSession
} from '@/infrastructure/identity/auth-session-service'
import { applyIncomingDeviceSession } from '@/infrastructure/auth/apply-incoming-device-session'
import { recordResidualProvenance } from '@/infrastructure/identity/residual-provenance-service'
import {
  claimByOtpApi,
  requestBindCodeApi,
  verifyBindCodeApi
} from '@/infrastructure/auth/bind-otp-api-client'
import {
  deviceSessionFromRegisterData,
  revokeOwnDeviceToken
} from '@/infrastructure/auth/device-register-api-client'
import { promoteAnonymousViaApi } from '@/infrastructure/auth/promote-anonymous-api-client'
import { clearAnonExchange401Backoff } from '@/infrastructure/identity/anon-exchange-401-backoff-service'
import {
  clearDeviceSession,
  getDeviceSession,
  setDeviceSession
} from '@/infrastructure/identity/device-session-service'
import { getTrialTokenSession } from '@/infrastructure/identity/trial-token-session-service'
import {
  clearAccountBinding,
  getAccountBinding,
  getOrCreateLocalProfile
} from '@/infrastructure/identity/local-profile-service'
import { getSyncPrefs, patchSyncPrefs } from '@/infrastructure/identity/sync-prefs-service'
import {
  clearSubscriptionSnapshot,
  isProActiveFromSnapshot,
  refreshSubscriptionSnapshot
} from '@/infrastructure/identity/subscription-service'
import { getPrivacyPrefs } from '@/infrastructure/identity/privacy-prefs-service'
import { hasAckedCurrentPrivacyNotice } from '@/core/identity/privacy-prefs'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { flowFail, flowOk, flowStart } from '@/infrastructure/logging/flow-log'
import { logger } from '@/infrastructure/logging/logger'
import {
  getWebsiteBaseUrl,
  openWebsiteAccountConnectPage,
  openWebsiteAccountConnectPagePassive,
  openWebsiteLoginPage
} from '@/infrastructure/browser/website-page'
import {
  beginUiBridgeConnectWait,
  broadcastRequestExtensionConnect,
  clearUiBridgeConnectWait,
  getUiBridgePortCount
} from '@/background/listeners/ui-bridge'
import { AUTH_SESSION_STORAGE_KEY } from '@/core/identity/auth-session'
import { DEVICE_SESSION_STORAGE_KEY } from '@/core/identity/device-session'
import {
  readChromeStorageSession,
  removeChromeStorageSession,
  writeChromeStorageSession
} from '@/infrastructure/storage/chrome-storage-session'
import {
  fetchRemoteSyncStatus,
  pullRemoteMemoryItems,
  pushRemoteMemoryItems,
  replaceRemoteWithLocalItems
} from '@/infrastructure/messaging/memory-sync-api-client'
import { ensureMemoryCloudSyncAlarm } from '@/infrastructure/sync/memory-cloud-sync-alarm'
import {
  finishSignOutSession,
  flushAccountExcerptsToCloud,
  parseCloudItems,
  requireAccessToken
} from '@/background/handlers/account-sync-shared'

/** 增量同步互斥，避免闹钟与手动触发并发写。 */
let incrementalSyncInFlight: Promise<RunIncrementalMemorySyncResponse> | null = null

/**
 * Worker pull 诚实归因：超压力点 / 分页条数不一致 → 专用 errorCode；其余走 fallback。
 * httpFetchFailure 的 message 即响应体 `error` 字面量。
 */
function resolveSyncPullFailureCode(
  error: unknown,
  fallback: AccountSyncErrorCode
): AccountSyncErrorCode {
  const message = error instanceof Error ? error.message : ''
  if (message === 'memory_pull_limit_exceeded') {
    return 'SYNC_PULL_LIMIT_EXCEEDED'
  }
  if (message === 'memory_pull_count_mismatch') {
    return 'SYNC_PULL_COUNT_MISMATCH'
  }
  return fallback
}

/** 确保有可用 access token（未过期则复用；过期才 refresh，并保留头像等展示字段）。 */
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

/** 等官网 ack 的最长时间；超时则打开账户页回退。 */
const CONNECT_ACK_TIMEOUT_MS = 2000
/** 手动 Connect：等 device-register / handoff 的最长时间。 */
const CONNECT_DONE_TIMEOUT_MS = 60_000
/** 被动接通：完成超时更短，避免后台标签长时间悬挂。 */
const PASSIVE_CONNECT_DONE_TIMEOUT_MS = 30_000

/** 被动接通后台标签 session 键（SW 重启后清扫残留）。 */
const PASSIVE_CONNECT_TAB_SESSION_KEY = 'yiveno:passive_connect_tab'
const PassiveConnectTabIdSchema = z.number().int()

/** AUTH_CONNECT_WEBSITE / 被动接通 单飞：带 passive 标记，手动 join 被动失败后可降级前台。 */
let connectWebsiteInFlight: {
  promise: Promise<AuthConnectWebsiteResponse>
  passive: boolean
} | null = null

/** maybePassiveConnectWebsiteAccount 函数级单飞。 */
let passiveConnectInFlight: Promise<void> | null = null

/** 持久化被动接通后台 tabId（失败忽略）。 */
async function persistPassiveConnectTabId(tabId: number): Promise<void> {
  try {
    await writeChromeStorageSession(PASSIVE_CONNECT_TAB_SESSION_KEY, tabId)
  } catch {
    // session 写入失败忽略
  }
}

/** 清除被动接通后台 tabId 记录（失败忽略）。 */
async function clearPersistedPassiveConnectTabId(): Promise<void> {
  try {
    await removeChromeStorageSession(PASSIVE_CONNECT_TAB_SESSION_KEY)
  } catch {
    // session 清除失败忽略
  }
}

/**
 * 模块首次加载：清扫 SW 重启前残留的被动接通后台标签。
 * 仅此生命周期开头执行一次；此时不可能有本 SW 内进行中的被动接通。
 */
async function sweepResidualPassiveConnectTab(): Promise<void> {
  try {
    const tabId = await readChromeStorageSession(
      PASSIVE_CONNECT_TAB_SESSION_KEY,
      PassiveConnectTabIdSchema
    )
    if (tabId === null) {
      return
    }
    try {
      await chrome.tabs.remove(tabId)
    } catch {
      // 标签已不存在等：忽略
    }
    await clearPersistedPassiveConnectTabId()
  } catch {
    // chrome / storage 不可用：忽略
  }
}

void sweepResidualPassiveConnectTab()

/** 启动一次手动接通并登记单飞。 */
function startManualConnectWebsite(): Promise<AuthConnectWebsiteResponse> {
  const promise = runAuthConnectWebsite({ passive: false }).finally(() => {
    if (connectWebsiteInFlight?.promise === promise) {
      connectWebsiteInFlight = null
    }
  })
  connectWebsiteInFlight = { promise, passive: false }
  return promise
}

/** 启动一次被动接通并登记单飞。 */
function startPassiveConnectWebsite(): Promise<AuthConnectWebsiteResponse> {
  const promise = runAuthConnectWebsite({ passive: true }).finally(() => {
    if (connectWebsiteInFlight?.promise === promise) {
      connectWebsiteInFlight = null
    }
  })
  connectWebsiteInFlight = { promise, passive: true }
  return promise
}

/**
 * 官网已登录时把设备接到扩展（手动 / 被动共用）。
 * 1) UI 桥 `request_extension_connect`（零导航）
 * 2) 无 ack → 打开 `/login?connect_extension=1`（被动走后台标签）
 * 等到 website_connect_result / handoff 写 device session / 超时。
 */
async function runAuthConnectWebsite(options: {
  passive: boolean
}): Promise<AuthConnectWebsiteResponse> {
  const startedAt = flowStart('Auth', 'AUTH_CONNECT_WEBSITE')
  const extensionId = chrome.runtime.id
  const doneTimeoutMs = options.passive ? PASSIVE_CONNECT_DONE_TIMEOUT_MS : CONNECT_DONE_TIMEOUT_MS

  // 已是**真实**登录态：幂等成功（device 或迁移窗旧会话）
  // AN5：匿名会话是可接通占位，不得当 alreadySignedIn 短路——否则 Connect 永不 register/handoff
  const existingDevice = await getDeviceSession()
  if (existingDevice?.userId && existingDevice.isAnonymous !== true) {
    flowOk('Auth', 'AUTH_CONNECT_WEBSITE', startedAt, { alreadySignedIn: true })
    return { ok: true, path: 'bridge' }
  }
  if (existingDevice?.isAnonymous === true) {
    logger.info('Auth', 'Connect：扩展为匿名占位，继续接通官网账号', {
      anonymousUserId: existingDevice.userId,
      passive: options.passive
    })
  }
  const existing = await getAuthSession()
  if (existing?.userId) {
    flowOk('Auth', 'AUTH_CONNECT_WEBSITE', startedAt, { alreadySignedIn: true })
    return { ok: true, path: 'bridge' }
  }

  let path: 'bridge' | 'account_tab' = 'bridge'
  let settled = false
  let ackTimer: ReturnType<typeof setTimeout> | undefined
  let doneTimer: ReturnType<typeof setTimeout> | undefined
  /** 被动路径后台标签；手动恒为 null */
  let passiveTabId: number | null = null

  const outcome = await new Promise<AuthConnectWebsiteResponse>(resolve => {
    const finish = (response: AuthConnectWebsiteResponse): void => {
      if (settled) {
        return
      }
      settled = true
      clearUiBridgeConnectWait()
      chrome.storage.onChanged.removeListener(onStorageChanged)
      if (ackTimer !== undefined) {
        clearTimeout(ackTimer)
      }
      if (doneTimer !== undefined) {
        clearTimeout(doneTimer)
      }
      if (options.passive) {
        // 被动路径：无论是否已赋值 tabId，finish 都清 session，避免 persist 竞态残留
        void clearPersistedPassiveConnectTabId()
      }
      if (passiveTabId !== null) {
        const tabIdToClose = passiveTabId
        passiveTabId = null
        try {
          void chrome.tabs.remove(tabIdToClose).catch(() => undefined)
        } catch {
          // 关闭失败忽略
        }
      }
      resolve(response)
    }

    const openConnectFallback = (): void => {
      if (options.passive) {
        void openWebsiteAccountConnectPagePassive()
          .then(tabId => {
            if (tabId === null) {
              finish({
                ok: false,
                errorCode: 'AUTH_CONNECT_WEBSITE_FAILED',
                error: 'open_tab_failed'
              })
              return
            }
            // finish 已抢先结束：立刻关泄漏标签，不赋值
            if (settled) {
              try {
                void chrome.tabs.remove(tabId).catch(() => undefined)
              } catch {
                // 关闭失败忽略
              }
              void clearPersistedPassiveConnectTabId()
              return
            }
            passiveTabId = tabId
            void persistPassiveConnectTabId(tabId).then(() => {
              // finish 可能在 persist 完成前已清 key；完成后若已 settled 再清一次
              if (settled) {
                void clearPersistedPassiveConnectTabId()
              }
            })
            logger.info('Auth', 'Connect：被动路径已打开后台账户页', { tabId })
          })
          .catch(error => {
            logger.warn('Auth', 'Connect：被动打开账户页失败', error)
            finish({
              ok: false,
              errorCode: 'AUTH_CONNECT_WEBSITE_FAILED',
              ...(error instanceof Error ? { error: error.message } : {})
            })
          })
        return
      }
      void openWebsiteAccountConnectPage()
        .then(() => {
          logger.info('Auth', 'Connect：无 ack，已打开账户页回退')
        })
        .catch(error => {
          logger.warn('Auth', 'Connect：打开账户页失败', error)
          finish({
            ok: false,
            errorCode: 'AUTH_CONNECT_WEBSITE_FAILED',
            ...(error instanceof Error ? { error: error.message } : {})
          })
        })
    }

    const onStorageChanged = (
      changes: Record<string, chrome.storage.StorageChange>,
      area: string
    ): void => {
      if (area !== 'local') {
        return
      }
      // handoff 写 device session（非 legacy auth）；真实账号写入即接通成功
      if (DEVICE_SESSION_STORAGE_KEY in changes) {
        const nextDevice = changes[DEVICE_SESSION_STORAGE_KEY]?.newValue
        if (
          nextDevice &&
          typeof nextDevice === 'object' &&
          nextDevice !== null &&
          'userId' in nextDevice &&
          (nextDevice as { isAnonymous?: unknown }).isAnonymous !== true
        ) {
          finish({ ok: true, path })
          return
        }
      }
      // 迁移窗：旧 auth_session 仍可能被写入
      if (AUTH_SESSION_STORAGE_KEY in changes) {
        const next = changes[AUTH_SESSION_STORAGE_KEY]?.newValue
        if (next && typeof next === 'object' && next !== null && 'userId' in next) {
          finish({ ok: true, path })
        }
      }
    }
    chrome.storage.onChanged.addListener(onStorageChanged)

    beginUiBridgeConnectWait({
      onAck: () => {
        path = 'bridge'
        if (ackTimer !== undefined) {
          clearTimeout(ackTimer)
        }
        logger.info('Auth', 'Connect：官网已 ack（零导航）')
      },
      onResult: status => {
        if (status === 'ok') {
          finish({ ok: true, path })
          return
        }
        if (status === 'account_mismatch') {
          finish({
            ok: false,
            errorCode: 'AUTH_CONNECT_WEBSITE_FAILED',
            cancelled: true
          })
          return
        }
        if (status === 'device_token_rejected') {
          finish({
            ok: false,
            errorCode: 'AUTH_CONNECT_WEBSITE_FAILED',
            error: 'device_token_rejected'
          })
          return
        }
        finish({
          ok: false,
          errorCode: 'AUTH_CONNECT_WEBSITE_FAILED',
          error: status
        })
      }
    })

    const portCount = broadcastRequestExtensionConnect(extensionId)
    logger.info('Auth', 'Connect：已广播 request_extension_connect', { portCount })

    ackTimer = setTimeout(() => {
      if (settled) {
        return
      }
      // 无 Port 或官网未 ack → 账户页原地 device-register
      path = 'account_tab'
      openConnectFallback()
    }, CONNECT_ACK_TIMEOUT_MS)

    doneTimer = setTimeout(() => {
      finish({
        ok: false,
        errorCode: 'AUTH_CONNECT_WEBSITE_FAILED',
        error: 'timeout'
      })
    }, doneTimeoutMs)

    // 无任何 Port：立刻走账户页（不必干等 ack）
    if (getUiBridgePortCount() === 0) {
      if (ackTimer !== undefined) {
        clearTimeout(ackTimer)
      }
      path = 'account_tab'
      openConnectFallback()
    }
  })

  if (outcome.ok) {
    flowOk('Auth', 'AUTH_CONNECT_WEBSITE', startedAt, { path: outcome.path })
  } else {
    flowFail('Auth', 'AUTH_CONNECT_WEBSITE', startedAt, outcome.error ?? outcome.errorCode)
  }
  return outcome
}

/**
 * AUTH_CONNECT_WEBSITE — 手动接通入口（软条 / 账号入口）。
 * 单飞：并发调用 join 进行中的 Promise；join 被动失败后降级跑前台手动路径。
 */
export async function handleAuthConnectWebsite(): Promise<AuthConnectWebsiteResponse> {
  if (connectWebsiteInFlight) {
    if (connectWebsiteInFlight.passive) {
      const joined = await connectWebsiteInFlight.promise
      if (joined.ok) {
        return joined
      }
      // 被动失败：用户点击需要前台反馈 → 新跑手动路径
      return startManualConnectWebsite()
    }
    return connectWebsiteInFlight.promise
  }
  return startManualConnectWebsite()
}

/**
 * 匿名试用 + 同浏览器官网已登录 → 自动接通。
 * 任何异常只 warn；不抛错、不挡 GET_AUTH_STATE。
 */
export async function maybePassiveConnectWebsiteAccount(): Promise<void> {
  if (passiveConnectInFlight) {
    return passiveConnectInFlight
  }
  passiveConnectInFlight = runMaybePassiveConnectWebsiteAccount().finally(() => {
    passiveConnectInFlight = null
  })
  return passiveConnectInFlight
}

/** 被动接通主体（由 {@link maybePassiveConnectWebsiteAccount} 单飞包裹）。 */
async function runMaybePassiveConnectWebsiteAccount(): Promise<void> {
  try {
    const device = await getDeviceSession()
    if (!device || device.isAnonymous !== true) {
      return
    }

    const legacy = await getAuthSession()
    if (legacy?.userId) {
      return
    }

    const ui = await readWebsiteAuthUiState()
    let pairKey: string
    let needsProbe = false
    if (ui?.signedIn === true && ui.userId?.trim()) {
      pairKey = buildPassiveConnectPairKey(device.userId, ui.userId.trim())
    } else if (ui && ui.signedIn === false) {
      // 官网已明确登出：不 probe、不接通
      return
    } else {
      // ui 为 null，或 signedIn 为 true 但无 userId → 先 skip 再 probe
      pairKey = buildPassiveConnectPairKey(device.userId, '')
      needsProbe = true
    }

    const attempt = await readPassiveWebsiteConnectAttempt()
    if (shouldSkipPassiveConnectAttempt(attempt, pairKey, Date.now())) {
      return
    }

    if (needsProbe) {
      const websiteSignedIn = await probeWebsiteSignedIn()
      if (!websiteSignedIn) {
        await writePassiveWebsiteConnectAttempt({
          pairKey,
          at: Date.now(),
          outcome: 'failed'
        })
        return
      }
      // probe 成功：不再二次 shouldSkip，直接接通
    }

    await writePassiveWebsiteConnectAttempt({
      pairKey,
      at: Date.now(),
      outcome: 'started'
    })

    let result: AuthConnectWebsiteResponse
    if (connectWebsiteInFlight) {
      result = await connectWebsiteInFlight.promise
    } else {
      result = await startPassiveConnectWebsite()
    }

    const outcome = result.ok ? 'ok' : result.cancelled === true ? 'mismatch' : 'failed'
    await writePassiveWebsiteConnectAttempt({
      pairKey,
      at: Date.now(),
      outcome
    })
  } catch (error) {
    logger.warn('Auth', '被动接通检查失败（忽略）', error)
  }
}

/**
 * PROBE_WEBSITE_SIGNED_IN — 后台打开官网 probe 页，探测是否已有网站会话。
 */
export async function handleProbeWebsiteSignedIn(): Promise<ProbeWebsiteSignedInResponse> {
  const startedAt = flowStart('Auth', 'PROBE_WEBSITE_SIGNED_IN')
  try {
    const websiteSignedIn = await probeWebsiteSignedIn()
    flowOk('Auth', 'PROBE_WEBSITE_SIGNED_IN', startedAt, { websiteSignedIn })
    return { ok: true, websiteSignedIn }
  } catch (error) {
    flowFail('Auth', 'PROBE_WEBSITE_SIGNED_IN', startedAt, error)
    return {
      ok: false,
      errorCode: 'WEBSITE_AUTH_PROBE_FAILED',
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
 */
export async function handleAuthSignOut(
  mode: AuthSignOutMode,
  options: AuthSignOutOptions = {}
): Promise<AuthSignOutResponse> {
  const deleteLocalExcerpts = options.deleteLocalExcerpts === true
  const startedAt = flowStart('Auth', 'AUTH_SIGN_OUT', { mode, deleteLocalExcerpts })
  try {
    const binding = await getAccountBinding()
    if (!binding) {
      await finishSignOutSession()
      flowOk('Auth', 'AUTH_SIGN_OUT', startedAt, {
        mode,
        clearedCount: 0,
        syncedCount: 0,
        releasedToLocalCount: 0,
        signedIn: false
      })
      return {
        ok: true,
        mode,
        clearedCount: 0,
        syncedCount: 0,
        releasedToLocalCount: 0
      }
    }

    let clearedCount = 0
    let syncedCount = 0
    let releasedToLocalCount = 0
    const remapOptions = { deleteLocalExcerpts }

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
      {
        const cleared = await clearAccountVaultOnSignOut(binding.accountId, remapOptions)
        clearedCount = cleared.clearedCount
        releasedToLocalCount = cleared.remappedBookmarks + cleared.remappedExcerpts
      }
    } else if (mode === 'keep_local') {
      {
        const cleared = await clearAccountVaultOnSignOut(binding.accountId, remapOptions)
        clearedCount = cleared.clearedCount
        releasedToLocalCount = cleared.remappedBookmarks + cleared.remappedExcerpts
      }
    } else if (mode === 'clear_local') {
      const purged = await purgeOwnerLocalData(binding.accountId, {
        clearGlobalPrivacyCaches: true
      })
      clearedCount = purged.clearedItemCount
      invalidateBookmarkSyncAlignmentCache()
    }

    await finishSignOutSession()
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
 * GET_AUTH_STATE — ensure device 会话 → 按凭证面 revalidate。
 * device：subscription 探针；invalid 匿名仅清会话，正式走 L1 全量回迁。
 * 旧 Supabase（迁移窗口）：租约+refresh 路径不变。
 */
export async function handleGetAuthState(): Promise<GetAuthStateResponse> {
  const startedAt = flowStart('Auth', 'GET_AUTH_STATE')
  try {
    await ensureDeviceSessionReady({ createAnonymous: false })
    const [binding, syncPrefs, deviceSession] = await Promise.all([
      getAccountBinding(),
      getSyncPrefs(),
      getDeviceSession()
    ])
    let session = deviceSession ? null : await getAuthSession()
    /** 本次 revalidate 结果；无 binding/session 时不拉订阅。 */
    let authRevalidateStatus: 'skipped' | 'valid' | 'invalid' | 'uncertain' | 'none' = 'none'

    // —— device 会话路径（无租约 / 无 refresh）——
    if (binding && deviceSession) {
      const revalidated = await revalidateDeviceSession(deviceSession, { force: true })
      authRevalidateStatus = revalidated.status
      if (revalidated.status === 'invalid') {
        if (deviceSession.isAnonymous) {
          // 匿名：不 flush、不清数据、不远程释放；仅清会话 + binding → 孤儿桶
          await recordResidualProvenance(binding.accountId, 'anonymous')
          await clearDeviceSession()
          await clearAccountBinding()
          await clearSubscriptionSnapshot()
          await patchSyncPrefs({ enabled: false })
          await ensureMemoryCloudSyncAlarm(false)
          await clearAuthValidationTimestamp()
          flowOk('Auth', 'GET_AUTH_STATE', startedAt, {
            signedIn: false,
            reason: 'device_revalidate_invalid_anonymous',
            detail: revalidated.reason,
            orphanedBucket: true
          })
          return {
            ok: true,
            signedIn: false,
            binding: null,
            syncPrefs: await getSyncPrefs()
          }
        }

        // 正式：复用 L1 remap + 回迁提示；本分支只清本机会话，不调远程 revoke
        const displacedAccountId = binding.accountId
        let flushOk = false
        try {
          await flushAccountExcerptsToCloud(displacedAccountId)
          flushOk = true
        } catch (error) {
          logger.warn('Auth', 'device invalid 退登前 flush 失败（仍全量回迁）', error)
        }
        try {
          await remapAccountVaultToLocalProfile(displacedAccountId)
        } catch (error) {
          logger.warn('Auth', 'device invalid 退登回迁账号桶失败', error)
        }
        try {
          await writeSignOutRemapNotice(flushOk)
        } catch (error) {
          logger.warn('Auth', '写回迁提示失败', error)
        }
        await clearDeviceSession()
        await clearAccountBinding()
        await clearSubscriptionSnapshot()
        await patchSyncPrefs({ enabled: false })
        await ensureMemoryCloudSyncAlarm(false)
        await clearAuthValidationTimestamp()
        flowOk('Auth', 'GET_AUTH_STATE', startedAt, {
          signedIn: false,
          reason: 'device_revalidate_invalid',
          detail: revalidated.reason,
          flushOk,
          remappedVault: true
        })
        return {
          ok: true,
          signedIn: false,
          binding: null,
          syncPrefs: await getSyncPrefs()
        }
      }
      // valid / skipped / uncertain：继续用 deviceSession
    } else if (binding && session) {
      // —— 旧 Supabase 会话（迁移失败 fail-open 窗口）——
      const revalidated = await revalidateAuthSession(session, { force: true })
      authRevalidateStatus = revalidated.status
      if (revalidated.status === 'valid') {
        if (
          revalidated.session.accessToken !== session.accessToken ||
          revalidated.session.refreshToken !== session.refreshToken ||
          revalidated.session.avatarUrl !== session.avatarUrl
        ) {
          await setAuthSession(revalidated.session)
        }
        session = revalidated.session
      } else if (revalidated.status === 'invalid') {
        const displacedAccountId = binding.accountId
        let flushOk = false
        try {
          await flushAccountExcerptsToCloud(displacedAccountId)
          flushOk = true
        } catch (error) {
          logger.warn('Auth', '会话作废退登前 flush 失败（仍全量回迁保留本机）', error)
        }
        try {
          await remapAccountVaultToLocalProfile(displacedAccountId)
        } catch (error) {
          logger.warn('Auth', '会话作废退登回迁账号桶失败', error)
        }
        try {
          await writeSignOutRemapNotice(flushOk)
        } catch (error) {
          logger.warn('Auth', '写回迁提示失败', error)
        }
        // 旧会话作废：尽力消费本地卸载票（若有）；无票则无法远程撤（租约/release 端点已删）
        try {
          await clearExtensionUninstallRevoke({ revokeRemote: true })
        } catch (error) {
          logger.warn('Auth', '会话作废退登清卸载票失败', error)
        }
        await clearAuthSession()
        await clearAccountBinding()
        await clearSubscriptionSnapshot()
        await patchSyncPrefs({ enabled: false })
        await ensureMemoryCloudSyncAlarm(false)
        await clearAuthValidationTimestamp()
        session = null
        flowOk('Auth', 'GET_AUTH_STATE', startedAt, {
          signedIn: false,
          reason: 'revalidate_invalid',
          detail: revalidated.reason,
          flushOk,
          openedLogin: false,
          remappedVault: true
        })
        return {
          ok: true,
          signedIn: false,
          binding: null,
          syncPrefs: await getSyncPrefs()
        }
      }
    }

    const stillBound = await getAccountBinding()
    const latestDevice = await getDeviceSession()
    const latestLegacy = latestDevice ? null : await getAuthSession()
    const hasCredential = Boolean(latestDevice || latestLegacy)

    if (stillBound && hasCredential) {
      if (authRevalidateStatus === 'valid' || authRevalidateStatus === 'skipped') {
        void refreshSubscriptionSnapshot().catch(() => undefined)
      }
    } else if (!stillBound || !hasCredential) {
      await clearSubscriptionSnapshot()
    }

    const signedIn = Boolean(stillBound && hasCredential)
    if (signedIn) {
      await clearAnonymousCaptchaRetryNeeded()
    }

    const profileEmail = latestDevice?.email ?? latestLegacy?.email
    const profileAvatar = latestDevice?.avatarUrl ?? latestLegacy?.avatarUrl
    const profileName = latestDevice?.displayName ?? latestLegacy?.displayName
    const cachedPreferredName = latestDevice?.preferredName?.trim() ?? ''
    const captchaRetry = !signedIn && (await isAnonymousCaptchaRetryNeeded())
    // 无凭证、无 binding：匿名会话尚未创建（懒创建 pending）
    const anonymousSessionPending = !signedIn && !latestDevice && !latestLegacy && !stillBound
    const trialSession = await getTrialTokenSession()
    const hasInstallTrialToken = Boolean(trialSession?.trialToken)

    let anonymousCaptchaFailureReason: 'timeout' | 'unreachable' | undefined
    let anonymousCaptchaRetryAt: string | undefined
    if (captchaRetry) {
      const captchaState = await getAnonymousCaptchaState()
      anonymousCaptchaFailureReason = captchaState?.reason ?? 'unreachable'
      const failedAtMs = captchaState ? Date.parse(captchaState.lastFailedAt) : Number.NaN
      if (Number.isFinite(failedAtMs)) {
        anonymousCaptchaRetryAt = new Date(
          failedAtMs + ANONYMOUS_CAPTCHA_BACKGROUND_COOLDOWN_MS
        ).toISOString()
      }
    }

    flowOk('Auth', 'GET_AUTH_STATE', startedAt, {
      signedIn,
      syncEnabled: syncPrefs.enabled,
      hasAvatar: Boolean(profileAvatar),
      isAnonymous: latestDevice?.isAnonymous ?? false,
      hasInstallTrialToken,
      anonymousCaptchaRetryNeeded: captchaRetry,
      anonymousCaptchaFailureReason,
      anonymousCaptchaRetryAt,
      anonymousSessionPending,
      credential: latestDevice ? 'device' : latestLegacy ? 'legacy' : 'none'
    })
    // 匿名试用 + 官网可能已登录：触发被动接通（不等待；结果经 device session 回流）
    if (signedIn && latestDevice?.isAnonymous === true) {
      void maybePassiveConnectWebsiteAccount().catch(() => undefined)
    }
    // 有设备会话时静默拉远端称呼（本机旧值不上传覆盖账号）
    if (latestDevice) {
      void refreshPreferredNameCacheQuietly()
    }
    return {
      ok: true,
      signedIn,
      binding: stillBound,
      syncPrefs: stillBound ? syncPrefs : await getSyncPrefs(),
      ...(profileEmail ? { email: profileEmail } : {}),
      ...(profileAvatar ? { avatarUrl: profileAvatar } : {}),
      ...(profileName ? { displayName: profileName } : {}),
      ...(cachedPreferredName ? { preferredName: cachedPreferredName } : {}),
      ...(latestDevice ? { isAnonymous: latestDevice.isAnonymous } : {}),
      ...(hasInstallTrialToken ? { hasInstallTrialToken: true } : {}),
      ...(captchaRetry ? { anonymousCaptchaRetryNeeded: true } : {}),
      ...(anonymousCaptchaFailureReason ? { anonymousCaptchaFailureReason } : {}),
      ...(anonymousCaptchaRetryAt ? { anonymousCaptchaRetryAt } : {}),
      ...(anonymousSessionPending ? { anonymousSessionPending: true } : {})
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
 * BIND_REQUEST_CODE — 发绑定 OTP；后台 Turnstile 默认非前景，拿不到 token → fail-closed。
 */
export async function handleBindRequestCode(input: {
  email: string
  locale: 'en' | 'zh'
  foreground?: boolean
}): Promise<BindRequestCodeResponse> {
  const startedAt = flowStart('Auth', 'BIND_REQUEST_CODE')
  try {
    const device = await getDeviceSession()
    if (!device) {
      flowOk('Auth', 'BIND_REQUEST_CODE', startedAt, { reason: 'no_device' })
      return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
    }
    if (!device.isAnonymous) {
      flowOk('Auth', 'BIND_REQUEST_CODE', startedAt, { reason: 'not_anonymous' })
      return { ok: false, errorCode: 'AUTH_PROMOTE_NOT_ANONYMOUS' }
    }

    const turnstileToken = await getTurnstileToken({
      foreground: input.foreground === true
    })
    if (!turnstileToken) {
      flowOk('Auth', 'BIND_REQUEST_CODE', startedAt, { reason: 'captcha_required' })
      return { ok: false, errorCode: 'AUTH_BIND_CAPTCHA_REQUIRED', error: 'captcha_required' }
    }

    const result = await requestBindCodeApi({
      deviceToken: device.deviceToken,
      email: input.email,
      turnstileToken,
      locale: input.locale
    })
    if (!result.ok) {
      flowOk('Auth', 'BIND_REQUEST_CODE', startedAt, {
        ok: false,
        status: result.status,
        error: result.error
      })
      return {
        ok: false,
        errorCode: 'AUTH_BIND_FAILED',
        error: result.error
      }
    }

    flowOk('Auth', 'BIND_REQUEST_CODE', startedAt, { ok: true })
    return { ok: true }
  } catch (error) {
    flowFail('Auth', 'BIND_REQUEST_CODE', startedAt, error)
    return {
      ok: false,
      errorCode: 'AUTH_BIND_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/**
 * BIND_VERIFY_CODE — 验 OTP → `{ branch, claimToken }`（不 log claimToken）。
 */
export async function handleBindVerifyCode(input: {
  email: string
  code: string
}): Promise<BindVerifyCodeResponse> {
  const startedAt = flowStart('Auth', 'BIND_VERIFY_CODE')
  try {
    const device = await getDeviceSession()
    if (!device) {
      flowOk('Auth', 'BIND_VERIFY_CODE', startedAt, { reason: 'no_device' })
      return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
    }
    if (!device.isAnonymous) {
      flowOk('Auth', 'BIND_VERIFY_CODE', startedAt, { reason: 'not_anonymous' })
      return { ok: false, errorCode: 'AUTH_PROMOTE_NOT_ANONYMOUS' }
    }

    const result = await verifyBindCodeApi({
      deviceToken: device.deviceToken,
      email: input.email,
      code: input.code
    })
    if (!result.ok) {
      flowOk('Auth', 'BIND_VERIFY_CODE', startedAt, {
        ok: false,
        status: result.status,
        error: result.error
      })
      return {
        ok: false,
        errorCode: 'AUTH_BIND_FAILED',
        error: result.error,
        ...(result.remainingAttempts !== undefined
          ? { remainingAttempts: result.remainingAttempts }
          : {})
      }
    }

    flowOk('Auth', 'BIND_VERIFY_CODE', startedAt, { branch: result.data.branch })
    return {
      ok: true,
      branch: result.data.branch,
      claimToken: result.data.claimToken
    }
  } catch (error) {
    flowFail('Auth', 'BIND_VERIFY_CODE', startedAt, error)
    return {
      ok: false,
      errorCode: 'AUTH_BIND_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/**
 * CONVERT_ANONYMOUS_ACCOUNT — 持 claimToken 走 promote / claim（Side Panel / Settings 共用）。
 */
export async function handleConvertAnonymousAccount(input: {
  email: string
  claimToken: string
  branch: 'promote' | 'claim'
}): Promise<ConvertAnonymousAccountResponse> {
  const startedAt = flowStart('Auth', 'CONVERT_ANONYMOUS_ACCOUNT')
  try {
    const device = await getDeviceSession()
    if (!device) {
      flowOk('Auth', 'CONVERT_ANONYMOUS_ACCOUNT', startedAt, { reason: 'no_device' })
      return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
    }
    if (!device.isAnonymous) {
      flowOk('Auth', 'CONVERT_ANONYMOUS_ACCOUNT', startedAt, { reason: 'not_anonymous' })
      return { ok: false, errorCode: 'AUTH_PROMOTE_NOT_ANONYMOUS' }
    }

    if (input.branch === 'promote') {
      const result = await promoteAnonymousViaApi(device.deviceToken, input.email, input.claimToken)
      if (!result.ok) {
        const errorCode: AccountSyncErrorCode =
          result.error === 'invalid_email' || result.status === 400
            ? 'AUTH_PROMOTE_INVALID_EMAIL'
            : result.error === 'email_conflict' || result.status === 409
              ? 'AUTH_PROMOTE_EMAIL_CONFLICT'
              : 'AUTH_PROMOTE_FAILED'
        flowOk('Auth', 'CONVERT_ANONYMOUS_ACCOUNT', startedAt, {
          ok: false,
          branch: 'promote',
          errorCode,
          status: result.status
        })
        return {
          ok: false,
          errorCode,
          ...(result.error ? { error: result.error } : {})
        }
      }

      // promote：同 token 翻转 isAnonymous；binding 不变
      await setDeviceSession({
        ...device,
        isAnonymous: false,
        email: result.data.email
      })
      flowOk('Auth', 'CONVERT_ANONYMOUS_ACCOUNT', startedAt, {
        branch: 'promote',
        userId: result.data.userId
      })
      return {
        ok: true,
        email: result.data.email,
        userId: result.data.userId,
        branch: 'promote'
      }
    }

    // claim：签发目标账号新 device → 撤旧匿名 token → 切会话
    const claimResult = await claimByOtpApi({
      deviceToken: device.deviceToken,
      claimToken: input.claimToken
    })
    if (!claimResult.ok) {
      const errorCode: AccountSyncErrorCode =
        claimResult.error === 'email_conflict' || claimResult.status === 409
          ? 'AUTH_PROMOTE_EMAIL_CONFLICT'
          : 'AUTH_CLAIM_FAILED'
      flowOk('Auth', 'CONVERT_ANONYMOUS_ACCOUNT', startedAt, {
        ok: false,
        branch: 'claim',
        errorCode,
        status: claimResult.status,
        error: claimResult.error
      })
      return {
        ok: false,
        errorCode,
        ...(claimResult.error ? { error: claimResult.error } : {})
      }
    }

    const oldToken = device.deviceToken
    // ① best-effort 撤旧匿名 device token；失败只记日志
    try {
      const revoked = await revokeOwnDeviceToken(oldToken)
      if (!revoked) {
        logger.warn('Auth', 'claim 后撤销旧匿名 device token 失败（不阻塞）')
      }
    } catch (error) {
      logger.warn('Auth', 'claim 后撤销旧匿名 device token 异常（不阻塞）', error)
    }

    const newSession = deviceSessionFromRegisterData(claimResult.data)
    // ② 与 handoff 匿名覆盖同款写入（共用 applyIncomingDeviceSession）
    await applyIncomingDeviceSession({
      deviceSession: newSession,
      bindAccountId: claimResult.data.userId
    })
    // claim 换发新 device token 后登记卸载票；失败不挡主流程
    try {
      await registerExtensionUninstallRevoke(claimResult.data.uninstallRevokeToken ?? null)
    } catch (error) {
      logger.warn('Auth', 'claim 卸载 revoke 登记失败（不阻断）', error)
    }
    // ④ 清匿名 401 退避；③ 迁移门闸由 UI 见 binding 变更后 refreshLoginMigrationGate
    void clearAnonExchange401Backoff().catch(() => undefined)

    const email = claimResult.data.email?.trim() || input.email
    flowOk('Auth', 'CONVERT_ANONYMOUS_ACCOUNT', startedAt, {
      branch: 'claim',
      userId: claimResult.data.userId
    })
    return {
      ok: true,
      email,
      userId: claimResult.data.userId,
      branch: 'claim'
    }
  } catch (error) {
    flowFail('Auth', 'CONVERT_ANONYMOUS_ACCOUNT', startedAt, error)
    return {
      ok: false,
      errorCode: 'AUTH_PROMOTE_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/**
 * ENSURE_ANONYMOUS_SESSION_BACKGROUND — Side Panel 准备阶段 / 冷却到期补触发后台匿名会话。
 * fire-and-forget：不 await 建成；冷却由 provider 把关。
 */
export function handleEnsureAnonymousSessionBackground(): EnsureAnonymousSessionBackgroundResponse {
  const startedAt = flowStart('Auth', 'ENSURE_ANONYMOUS_SESSION_BACKGROUND')
  requestAnonymousSessionForCloudNeed('sidepanel_preparation')
  flowOk('Auth', 'ENSURE_ANONYMOUS_SESSION_BACKGROUND', startedAt, { outcome: 'triggered' })
  return { ok: true }
}

/**
 * REFRESH_AUTH_PROFILE — 主动 getUser 刷新头像/展示名（Settings / Header 缺图自愈）。
 * 不替代登录；失败保留原 session。
 */
export async function handleRefreshAuthProfile(): Promise<RefreshAuthProfileResponse> {
  const startedAt = flowStart('Auth', 'REFRESH_AUTH_PROFILE')
  try {
    const [binding, session] = await Promise.all([getAccountBinding(), getAuthSession()])
    if (!binding || !session) {
      return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
    }

    // access 将过期时先 refresh，再 getUser
    const token = await requireAccessToken()
    if (!token) {
      return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
    }
    const latestSession = (await getAuthSession()) ?? session
    const updated = await refreshAuthProfileFields(latestSession)
    if (!updated) {
      flowFail('Auth', 'REFRESH_AUTH_PROFILE', startedAt, new Error('getUser_failed'))
      return { ok: false, errorCode: 'AUTH_PROFILE_REFRESH_FAILED' }
    }

    await setAuthSession(updated)
    flowOk('Auth', 'REFRESH_AUTH_PROFILE', startedAt, {
      hasAvatar: Boolean(updated.avatarUrl),
      hasDisplayName: Boolean(updated.displayName)
    })
    return {
      ok: true,
      ...(updated.email ? { email: updated.email } : {}),
      ...(updated.avatarUrl ? { avatarUrl: updated.avatarUrl } : {}),
      ...(updated.displayName ? { displayName: updated.displayName } : {})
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

/** GET_SYNC_STATUS */
export async function handleGetSyncStatus(): Promise<GetSyncStatusResponse> {
  const startedAt = flowStart('MemorySync', 'GET_SYNC_STATUS')
  try {
    const [binding, syncPrefs, profile, privacyPrefs] = await Promise.all([
      getAccountBinding(),
      getSyncPrefs(),
      getOrCreateLocalProfile(),
      getPrivacyPrefs()
    ])
    const privacyNoticeAcked = hasAckedCurrentPrivacyNotice(privacyPrefs)

    // 单事务单游标聚合；syncable / pending 复用 isCloudSyncableMemoryItem（默认不含软删）
    const sameOwnerAsLocal = Boolean(binding) && binding!.accountId === profile.localProfileId
    const accountAgg = binding
      ? await memoryItemRepository.aggregateOwnerSyncCounts(
          binding.accountId,
          syncPrefs.lastPushedAt ? { lastPushedAt: syncPrefs.lastPushedAt } : {}
        )
      : { total: 0, syncable: 0, pendingPush: 0 }
    const localProfileAgg = sameOwnerAsLocal
      ? accountAgg
      : await memoryItemRepository.aggregateOwnerSyncCounts(profile.localProfileId)
    const accountOwnerCount = accountAgg.total
    const localProfileOwnerCount = localProfileAgg.total
    const localCount =
      binding && binding.accountId !== profile.localProfileId
        ? accountOwnerCount + localProfileOwnerCount
        : binding
          ? accountOwnerCount
          : localProfileOwnerCount

    // 待上云：仅账号 owner 桶
    const pendingPushCount = binding ? accountAgg.pendingPush : 0

    // 本机可云同步摘录数（两桶去重）
    const localSyncableCount =
      accountAgg.syncable + (sameOwnerAsLocal ? 0 : localProfileAgg.syncable)

    if (!binding) {
      flowOk('MemorySync', 'GET_SYNC_STATUS', startedAt, {
        signedIn: false,
        localCount,
        pendingPushCount,
        localSyncableCount
      })
      return {
        ok: true,
        signedIn: false,
        syncEnabled: syncPrefs.enabled,
        localCount,
        accountOwnerCount: 0,
        localProfileOwnerCount,
        remoteCount: 0,
        latestRemoteUpdatedAt: null,
        privacyNoticeAcked,
        pendingPushCount,
        localSyncableCount,
        ...(syncPrefs.lastPulledAt ? { lastPulledAt: syncPrefs.lastPulledAt } : {}),
        ...(syncPrefs.lastPushedAt ? { lastPushedAt: syncPrefs.lastPushedAt } : {})
      }
    }

    const token = await requireAccessToken()
    if (!token) {
      return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
    }

    const remote = await fetchRemoteSyncStatus(token.accessToken)

    flowOk('MemorySync', 'GET_SYNC_STATUS', startedAt, {
      localCount,
      remoteCount: remote.remoteCount,
      privacyNoticeAcked,
      pendingPushCount,
      localSyncableCount
    })

    return {
      ok: true,
      signedIn: true,
      syncEnabled: syncPrefs.enabled,
      localCount,
      accountOwnerCount,
      localProfileOwnerCount,
      remoteCount: remote.remoteCount,
      latestRemoteUpdatedAt: remote.latestUpdatedAt,
      privacyNoticeAcked,
      pendingPushCount,
      localSyncableCount,
      ...(syncPrefs.lastPulledAt ? { lastPulledAt: syncPrefs.lastPulledAt } : {}),
      ...(syncPrefs.lastPushedAt ? { lastPushedAt: syncPrefs.lastPushedAt } : {})
    }
  } catch (error) {
    flowFail('MemorySync', 'GET_SYNC_STATUS', startedAt, error)
    return {
      ok: false,
      errorCode: 'SYNC_STATUS_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/** SET_MCP_READ_ONLY：本机已由 Settings 写入；此处同步云端 KV 门禁。 */
export async function handleSetMcpReadOnly(enabled: boolean): Promise<SetMcpReadOnlyResponse> {
  const startedAt = flowStart('Mcp', 'SET_MCP_READ_ONLY', { enabled })
  try {
    // 与其它账户 handler 一致：优先 device token，迁移窗回退 Supabase access
    const token = await requireAccessToken()
    if (!token) {
      flowOk('Mcp', 'SET_MCP_READ_ONLY', startedAt, { reason: 'not_signed_in', enabled })
      // 真未登录仅本机门禁；云端 MCP 不可用
      return { ok: true, enabled }
    }
    const remote = await putMcpReadOnlyRemote({
      accessToken: token.accessToken,
      enabled
    })
    if (!remote.ok) {
      flowFail('Mcp', 'SET_MCP_READ_ONLY', startedAt, new Error(remote.error))
      return { ok: false, errorCode: 'MCP_REMOTE_UPDATE_FAILED', error: remote.error }
    }
    flowOk('Mcp', 'SET_MCP_READ_ONLY', startedAt, { enabled })
    return { ok: true, enabled }
  } catch (error) {
    flowFail('Mcp', 'SET_MCP_READ_ONLY', startedAt, error)
    return {
      ok: false,
      errorCode: 'MCP_REMOTE_UPDATE_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/** SET_SYNC_ENABLED */
export async function handleSetSyncEnabled(enabled: boolean): Promise<SetSyncEnabledResponse> {
  const startedAt = flowStart('MemorySync', 'SET_SYNC_ENABLED', { enabled })
  try {
    const binding = await getAccountBinding()
    if (!binding) {
      return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
    }

    // 开同步须有效 Pro（Normative：同步 = Pro + 登录 + 开关）
    if (enabled) {
      if (!(await isProActiveFromSnapshot())) {
        flowFail('MemorySync', 'SET_SYNC_ENABLED', startedAt, new Error('SYNC_PRO_REQUIRED'))
        return { ok: false, errorCode: 'SYNC_PRO_REQUIRED' }
      }
      const privacyPrefs = await getPrivacyPrefs()
      if (!hasAckedCurrentPrivacyNotice(privacyPrefs)) {
        flowFail('MemorySync', 'SET_SYNC_ENABLED', startedAt, new Error('PRIVACY_NOTICE_REQUIRED'))
        return { ok: false, errorCode: 'PRIVACY_NOTICE_REQUIRED' }
      }
    }

    const syncPrefs = await patchSyncPrefs({ enabled })

    if (!enabled) {
      await ensureMemoryCloudSyncAlarm(false)
      flowOk('MemorySync', 'SET_SYNC_ENABLED', startedAt, { enabled: false })
      return {
        ok: true,
        syncPrefs,
        localCount: 0,
        remoteCount: 0
      }
    }

    // 开启同步：空侧自动对齐；两边都有 → 按 id 并集（updatedAt 较新胜）写回两侧
    // 对齐失败则关回同步，避免「开关已开、云端已被半写」的假成功态
    const failOpen = async (
      errorCode: AccountSyncErrorCode,
      error?: string
    ): Promise<SetSyncEnabledResponse> => {
      await patchSyncPrefs({ enabled: false })
      return {
        ok: false,
        errorCode,
        ...(error ? { error } : {})
      }
    }

    const statusBefore = await handleGetSyncStatus()
    if (!statusBefore.ok) {
      return failOpen(statusBefore.errorCode, statusBefore.error)
    }

    if (statusBefore.localCount > 0 && statusBefore.remoteCount === 0) {
      const replaced = await handleSyncReplaceWithLocal()
      if (!replaced.ok) {
        return failOpen(replaced.errorCode, replaced.error)
      }
    } else if (statusBefore.localCount === 0 && statusBefore.remoteCount > 0) {
      const replaced = await handleSyncReplaceWithRemote()
      if (!replaced.ok) {
        return failOpen(replaced.errorCode, replaced.error)
      }
    } else if (statusBefore.localCount > 0 && statusBefore.remoteCount > 0) {
      const merged = await handleSyncMergeLocalAndRemote()
      if (!merged.ok) {
        return failOpen(merged.errorCode, merged.error)
      }
    }

    const status = await handleGetSyncStatus()
    if (!status.ok) {
      await ensureMemoryCloudSyncAlarm(true)
      return {
        ok: false,
        errorCode: status.errorCode,
        ...(status.error ? { error: status.error } : {})
      }
    }

    await ensureMemoryCloudSyncAlarm(true)

    flowOk('MemorySync', 'SET_SYNC_ENABLED', startedAt, {
      enabled,
      localCount: status.localCount,
      remoteCount: status.remoteCount
    })

    return {
      ok: true,
      syncPrefs: await getSyncPrefs(),
      localCount: status.localCount,
      remoteCount: status.remoteCount
    }
  } catch (error) {
    flowFail('MemorySync', 'SET_SYNC_ENABLED', startedAt, error)
    return {
      ok: false,
      errorCode: 'SYNC_PREFS_UPDATE_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/**
 * 本机 ∪ 云端按 id 合并，写回本机与云端（开同步双边都有时）。
 * 同 id：updatedAt 较新胜；相等保留云端。孤儿桶不动。
 * 先写云端再写本机；pull 空但 status 有数则中止，防止 454→5。
 */
export async function handleSyncMergeLocalAndRemote(): Promise<
  | { ok: true; mergedCount: number; backupId: string }
  | { ok: false; errorCode: AccountSyncErrorCode; error?: string }
> {
  const startedAt = flowStart('MemorySync', 'SYNC_MERGE_LOCAL_REMOTE')
  try {
    const [binding, profile, token] = await Promise.all([
      getAccountBinding(),
      getOrCreateLocalProfile(),
      requireAccessToken()
    ])
    if (!binding || !token) {
      return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
    }

    const remoteStatus = await fetchRemoteSyncStatus(token.accessToken)
    await remapLocalProfileToAccountIfNoPendingExcerpts(profile.localProfileId, binding.accountId)
    const localItems = await memoryItemRepository.listAllByOwnerId(binding.accountId, {
      includeDeleted: true
    })
    const remoteRaw = await pullRemoteMemoryItems(token.accessToken)
    const remoteParsed = parseCloudItems(remoteRaw)

    // status 显示有云端数据，但 pull/Zod 解析后为空 → 禁止继续（否则会用本机 5 条盖掉云）
    if (remoteStatus.remoteCount > 0 && remoteParsed.length === 0) {
      flowFail('MemorySync', 'SYNC_MERGE_LOCAL_REMOTE', startedAt, new Error('pull_empty_mismatch'))
      return {
        ok: false,
        errorCode: 'SYNC_MERGE_FAILED',
        error: 'pull_empty_mismatch'
      }
    }
    if (remoteRaw.length > 0 && remoteParsed.length < remoteRaw.length) {
      flowFail('MemorySync', 'SYNC_MERGE_LOCAL_REMOTE', startedAt, new Error('pull_parse_dropped'))
      return {
        ok: false,
        errorCode: 'SYNC_MERGE_FAILED',
        error: `pull_parse_dropped:${remoteRaw.length - remoteParsed.length}`
      }
    }

    // ADR-017：仅摘录参与云侧并集；本机 bookmark 保留在 merged 内但不出站
    const remoteItems = filterCloudSyncableMemoryItems(remoteParsed)
    const merged = mergeMemoryItemsByUpdatedAt(localItems, remoteItems, binding.accountId)
    if (merged.length < remoteItems.length || merged.length < localItems.length) {
      flowFail('MemorySync', 'SYNC_MERGE_LOCAL_REMOTE', startedAt, new Error('merge_shrunk'))
      return { ok: false, errorCode: 'SYNC_MERGE_FAILED', error: 'merge_shrunk' }
    }

    const outbound = filterCloudSyncableMemoryItems(merged)
    // 先盖云（ADR-017 允许相对历史 bookmark 缩量），成功后再写本机全集
    const result = await replaceRemoteWithLocalItems(token.accessToken, outbound, {
      allowDestructiveShrink: true
    })
    await memoryItemRepository.replaceOwnerItems(binding.accountId, merged)
    const now = new Date().toISOString()
    await patchSyncPrefs({
      enabled: true,
      lastPushedAt: now,
      lastPulledAt: now
    })

    flowOk('MemorySync', 'SYNC_MERGE_LOCAL_REMOTE', startedAt, {
      localCount: localItems.length,
      remoteCount: remoteItems.length,
      mergedCount: merged.length,
      backupId: result.backupId
    })
    return { ok: true, mergedCount: merged.length, backupId: result.backupId }
  } catch (error) {
    flowFail('MemorySync', 'SYNC_MERGE_LOCAL_REMOTE', startedAt, error)
    return {
      ok: false,
      errorCode: resolveSyncPullFailureCode(error, 'SYNC_MERGE_FAILED'),
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/**
 * 为增量同步装载本机参与 LWW / push 的条目。
 * - 无 lastPushedAt：全表（含软删）
 * - 有水位：by_owner_updated 增量 + 远程 id 点查补齐（保证结果集与全量 merge 等价）
 */
async function loadLocalItemsForIncrementalSync(input: {
  accountId: string
  lastPushedAt: string | undefined
  remoteItems: readonly MemoryItem[]
}): Promise<MemoryItem[]> {
  const localById = new Map<string, MemoryItem>()

  if (!input.lastPushedAt) {
    const all = await memoryItemRepository.listAllByOwnerId(input.accountId, {
      includeDeleted: true
    })
    for (const item of all) {
      localById.set(item.id, item)
    }
  } else {
    const incremental = await memoryItemRepository.listByOwnerUpdatedAfter(
      input.accountId,
      input.lastPushedAt,
      { includeDeleted: true }
    )
    for (const item of incremental) {
      localById.set(item.id, item)
    }
    for (const remote of input.remoteItems) {
      if (localById.has(remote.id)) {
        continue
      }
      const existing = await memoryItemRepository.getById(remote.id, input.accountId, {
        includeDeleted: true
      })
      if (existing) {
        localById.set(existing.id, existing)
      }
    }
  }

  return [...localById.values()]
}

/**
 * 增量云同步：pull(since) → LWW 写入本机 → push 水位后变更。
 * 定时闹钟与设置「立即同步」共用；不走整侧 replace。
 */
export async function handleIncrementalMemorySync(): Promise<RunIncrementalMemorySyncResponse> {
  if (incrementalSyncInFlight) {
    return incrementalSyncInFlight
  }

  incrementalSyncInFlight = runIncrementalMemorySync().finally(() => {
    incrementalSyncInFlight = null
  })
  return incrementalSyncInFlight
}

async function runIncrementalMemorySync(): Promise<RunIncrementalMemorySyncResponse> {
  const startedAt = flowStart('MemorySync', 'INCREMENTAL_SYNC')
  try {
    if (!readBrowserOnline()) {
      return { ok: false, errorCode: 'SYNC_INCREMENTAL_OFFLINE' }
    }

    const [binding, syncPrefs, profile, token] = await Promise.all([
      getAccountBinding(),
      getSyncPrefs(),
      getOrCreateLocalProfile(),
      requireAccessToken()
    ])

    if (!binding || !token) {
      return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
    }
    if (!syncPrefs.enabled) {
      flowOk('MemorySync', 'INCREMENTAL_SYNC', startedAt, { skipped: true, reason: 'disabled' })
      return {
        ok: false,
        errorCode: 'SYNC_INCREMENTAL_FAILED',
        error: 'sync_disabled'
      }
    }

    await remapLocalProfileToAccountIfNoPendingExcerpts(profile.localProfileId, binding.accountId)

    const since = syncPrefs.lastPulledAt
    const remoteRaw = await pullRemoteMemoryItems(token.accessToken, {
      ...(since ? { since } : {})
    })
    const remoteParsed = parseCloudItems(remoteRaw)

    // 全量 pull：status 有数但 Zod 解析为空 → 中止（防再演 454→5）；类型策略过滤不算解析失败
    if (!since) {
      const remoteStatus = await fetchRemoteSyncStatus(token.accessToken)
      if (remoteStatus.remoteCount > 0 && remoteParsed.length === 0) {
        flowFail('MemorySync', 'INCREMENTAL_SYNC', startedAt, new Error('pull_empty_mismatch'))
        return {
          ok: false,
          errorCode: 'SYNC_INCREMENTAL_FAILED',
          error: 'pull_empty_mismatch'
        }
      }
    }
    if (remoteRaw.length > 0 && remoteParsed.length < remoteRaw.length) {
      flowFail('MemorySync', 'INCREMENTAL_SYNC', startedAt, new Error('pull_parse_dropped'))
      return {
        ok: false,
        errorCode: 'SYNC_INCREMENTAL_FAILED',
        error: `pull_parse_dropped:${remoteRaw.length - remoteParsed.length}`
      }
    }

    const remoteItems = filterCloudSyncableMemoryItems(remoteParsed)

    // 本机：有 push 水位则 by_owner_updated 增量；无水位全量。再补齐远程命中但未入增量窗的本机行。
    const localBefore = await loadLocalItemsForIncrementalSync({
      accountId: binding.accountId,
      lastPushedAt: syncPrefs.lastPushedAt,
      remoteItems
    })

    const merged = mergeMemoryItemsByUpdatedAt(localBefore, remoteItems, binding.accountId)
    // 增量：只写回相对本机有变化的条目（含软删）
    const localById = new Map(localBefore.map(item => [item.id, item]))
    const changedLocally = merged.filter(item => {
      const prev = localById.get(item.id)
      return !prev || prev.updatedAt !== item.updatedAt || prev.deletedAt !== item.deletedAt
    })
    if (changedLocally.length > 0) {
      await memoryItemRepository.putMany(changedLocally)
    }

    const toPush = selectMemoryItemsToPush(merged, syncPrefs.lastPushedAt)
    const pushResult = await pushRemoteMemoryItems(token.accessToken, toPush)

    const now = new Date().toISOString()
    const nextPulledAt =
      remoteItems.length > 0
        ? remoteItems.reduce(
            (max, item) => (item.updatedAt > max ? item.updatedAt : max),
            remoteItems[0]!.updatedAt
          )
        : (since ?? now)
    // 水位只取本机实际 push 项最大 updatedAt，且不高于本机墙钟（防远端超前时钟饿死本机新写）
    const nextPushedAt =
      toPush.length > 0
        ? (() => {
            const maxPushed = toPush.reduce(
              (max, item) => (item.updatedAt > max ? item.updatedAt : max),
              toPush[0]!.updatedAt
            )
            return maxPushed > now ? now : maxPushed
          })()
        : (syncPrefs.lastPushedAt ?? now)

    await patchSyncPrefs({
      lastPulledAt: nextPulledAt,
      lastPushedAt: nextPushedAt
    })

    flowOk('MemorySync', 'INCREMENTAL_SYNC', startedAt, {
      pulled: remoteItems.length,
      changedLocally: changedLocally.length,
      pushed: pushResult.written,
      // 增量工作集（水位邻域 + 远程点查补齐后的 LWW 并集），非全库
      incrementalWorkingSetSize: merged.length,
      since: since ?? null,
      lastPulledAt: nextPulledAt,
      lastPushedAt: nextPushedAt
    })

    return {
      ok: true,
      pulled: remoteItems.length,
      pushed: pushResult.written,
      mergedLocal: merged.length,
      lastPulledAt: nextPulledAt,
      lastPushedAt: nextPushedAt
    }
  } catch (error) {
    flowFail('MemorySync', 'INCREMENTAL_SYNC', startedAt, error)
    return {
      ok: false,
      errorCode: resolveSyncPullFailureCode(error, 'SYNC_INCREMENTAL_FAILED'),
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/** 本机盖云对齐（仅 SET_SYNC_ENABLED 内部；策略 A：本机空库且云端有数时拒绝，防误清空云） */
export async function handleSyncReplaceWithLocal(): Promise<SyncReplaceWithLocalResponse> {
  const startedAt = flowStart('MemorySync', 'SYNC_REPLACE_WITH_LOCAL')
  try {
    const [binding, profile, token] = await Promise.all([
      getAccountBinding(),
      getOrCreateLocalProfile(),
      requireAccessToken()
    ])
    if (!binding || !token) {
      return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
    }

    await remapLocalProfileToAccountIfNoPendingExcerpts(profile.localProfileId, binding.accountId)
    const items = await memoryItemRepository.listAllByOwnerId(binding.accountId, {
      includeDeleted: true
    })
    const outbound = filterCloudSyncableMemoryItems(items)

    // 本机同步面为空时：云端有数 → 拒；两边皆空 → 跳过写云（无备份）
    if (outbound.length === 0) {
      const remote = await fetchRemoteSyncStatus(token.accessToken)
      if (remote.remoteCount > 0) {
        flowFail(
          'MemorySync',
          'SYNC_REPLACE_WITH_LOCAL',
          startedAt,
          new Error('SYNC_REPLACE_LOCAL_EMPTY')
        )
        return { ok: false, errorCode: 'SYNC_REPLACE_LOCAL_EMPTY' }
      }
      await patchSyncPrefs({ enabled: true })
      flowOk('MemorySync', 'SYNC_REPLACE_WITH_LOCAL', startedAt, {
        written: 0,
        skippedEmptyBoth: true
      })
      return { ok: true, written: 0, backupId: '' }
    }

    // ADR-017：出站仅摘录；允许缩量摘除云端历史 bookmark
    const result = await replaceRemoteWithLocalItems(token.accessToken, outbound, {
      allowDestructiveShrink: true
    })
    await patchSyncPrefs({
      enabled: true,
      lastPushedAt: new Date().toISOString()
    })

    flowOk('MemorySync', 'SYNC_REPLACE_WITH_LOCAL', startedAt, result)
    return { ok: true, written: result.written, backupId: result.backupId }
  } catch (error) {
    flowFail('MemorySync', 'SYNC_REPLACE_WITH_LOCAL', startedAt, error)
    const remoteDenied = error instanceof Error && error.message === 'empty_local_replace_denied'
    return {
      ok: false,
      errorCode: remoteDenied ? 'SYNC_REPLACE_LOCAL_EMPTY' : 'SYNC_REPLACE_LOCAL_FAILED',
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

/** 云盖本机对齐（仅 SET_SYNC_ENABLED 内部；策略 B） */
export async function handleSyncReplaceWithRemote(): Promise<SyncReplaceWithRemoteResponse> {
  const startedAt = flowStart('MemorySync', 'SYNC_REPLACE_WITH_REMOTE')
  try {
    const [binding, profile, token] = await Promise.all([
      getAccountBinding(),
      getOrCreateLocalProfile(),
      requireAccessToken()
    ])
    if (!binding || !token) {
      return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
    }

    const localRemap = await remapLocalProfileToAccountIfNoPendingExcerpts(
      profile.localProfileId,
      binding.accountId
    )
    const localItems = await memoryItemRepository.listAllByOwnerId(binding.accountId, {
      includeDeleted: true
    })
    const remoteRaw = await pullRemoteMemoryItems(token.accessToken)
    const remoteStatus = await fetchRemoteSyncStatus(token.accessToken)
    const remoteParsedRaw = parseCloudItems(remoteRaw)

    // status 有数但 Zod 解析为空 → 禁止写本机（与 merge / 增量全量 pull 对齐）
    if (remoteStatus.remoteCount > 0 && remoteParsedRaw.length === 0) {
      flowFail(
        'MemorySync',
        'SYNC_REPLACE_WITH_REMOTE',
        startedAt,
        new Error('pull_empty_mismatch')
      )
      return {
        ok: false,
        errorCode: 'SYNC_REPLACE_REMOTE_FAILED',
        error: 'pull_empty_mismatch'
      }
    }
    if (remoteRaw.length > 0 && remoteParsedRaw.length < remoteRaw.length) {
      flowFail('MemorySync', 'SYNC_REPLACE_WITH_REMOTE', startedAt, new Error('pull_parse_dropped'))
      return {
        ok: false,
        errorCode: 'SYNC_REPLACE_REMOTE_FAILED',
        error: `pull_parse_dropped:${remoteRaw.length - remoteParsedRaw.length}`
      }
    }

    const remoteParsed = remoteParsedRaw.map(item => ({
      ...item,
      ownerId: binding.accountId
    }))
    // ADR-017：只应用远程摘录；与本机并集以保留本机书签
    const remoteItems = filterCloudSyncableMemoryItems(remoteParsed)
    const merged = mergeMemoryItemsByUpdatedAt(localItems, remoteItems, binding.accountId)

    // 有 pending 摘录时不得静默清空 localProfile 桶
    if (
      profile.localProfileId !== binding.accountId &&
      (localRemap.remapped || localRemap.activeExcerptCount === 0)
    ) {
      // 本地档已 remap 或无 pending 摘录：整桶销毁残留派生（非同步合并面）
      await purgeOwnerLocalData(profile.localProfileId, {
        clearGlobalPrivacyCaches: false
      })
    }
    // 条目替换；裁剪图 / 页预览 / 画像事实保留，仅联动清被移除条目派生
    const written = await memoryItemRepository.replaceOwnerItems(binding.accountId, merged)
    const now = new Date().toISOString()
    // 水位取云端同步面最大 updatedAt；无同步面条目时写墙钟
    const lastPulledAt =
      remoteItems.length > 0
        ? remoteItems.reduce(
            (max, item) => (item.updatedAt > max ? item.updatedAt : max),
            remoteItems[0]!.updatedAt
          )
        : now
    // 本路径不出站 push。对齐后若无「相对云端仍待推」的同步面条目，推进 lastPushedAt，
    // 否则卸载警告会把刚拉回的摘录全算 pending（新装 lastPushedAt=null → 全量待推）。
    // 空出站水位口径与增量成功分支一致：无待推 → 对齐完成墙钟 now。
    const remoteById = new Map(remoteItems.map(item => [item.id, item]))
    const pendingOutbound = filterCloudSyncableMemoryItems(merged).filter(item => {
      const remote = remoteById.get(item.id)
      return !remote || item.updatedAt > remote.updatedAt
    })
    const lastPushedAt = pendingOutbound.length === 0 ? now : undefined
    await patchSyncPrefs({
      enabled: true,
      lastPulledAt,
      ...(lastPushedAt ? { lastPushedAt } : {})
    })

    flowOk('MemorySync', 'SYNC_REPLACE_WITH_REMOTE', startedAt, {
      written,
      remoteSyncable: remoteItems.length,
      remoteParsed: remoteParsed.length,
      lastPulledAt,
      ...(lastPushedAt ? { lastPushedAt } : { pendingOutbound: pendingOutbound.length })
    })
    return { ok: true, written }
  } catch (error) {
    flowFail('MemorySync', 'SYNC_REPLACE_WITH_REMOTE', startedAt, error)
    return {
      ok: false,
      errorCode: resolveSyncPullFailureCode(error, 'SYNC_REPLACE_REMOTE_FAILED'),
      ...(error instanceof Error ? { error: error.message } : {})
    }
  }
}

export {
  handleGetLoginMigrationStatus,
  handleResolveLoginMigration,
  handleAckPrivacyNotice,
  handleDeleteCloudMemory,
  handleDeleteAccount,
  handleExportLocalMemory,
  handleClearLocalMemory,
  handleClearLocalRecallAdaptation,
  handleGetSubscriptionStatus
} from '@/background/handlers/account-vault-handlers'
