/**
 * 账户登录与云同步 Background 编排（Phase C 铺路）。
 * 登录主路径：打开官网 → external handoff 写入 session（扩展不做 OAuth）。
 */

import { z } from 'zod'

import { clearAccountVaultOnSignOut } from '@/application/identity/clear-account-vault-on-sign-out'
import { remapLocalProfileToAccountIfNoPendingExcerpts } from '@/application/identity/login-migration'
import { summarizeOrphanOwnerBuckets } from '@/application/identity/orphan-owner-buckets'
import { purgeOwnerLocalData } from '@/application/identity/purge-owner-local-data'
import { purgeDeviceLocalVault } from '@/application/identity/purge-device-local-vault'
import {
  countPendingBookmarkNotes,
  countPendingNoteEntries,
  countPendingPreference
} from '@/application/sync/count-asset-pending'
import {
  alignPreferenceAssets,
  runIncrementalPreferenceAssetSync
} from '@/application/sync/preference-asset-sync'
import { synthesizeUnbackfilledBookmarkNotes } from '@/application/sync/synthesize-unbackfilled-bookmark-notes'
import { isBookmarkNoteTombstone } from '@/core/memory/bookmark-note-annotation'
import type { MemoryItem } from '@/core/memory/memory-item'
import { filterCloudSyncableMemoryItems } from '@/core/memory/memory-item-type'
import { mergeMemoryItemsByUpdatedAt } from '@/core/memory/merge-memory-items-by-updated-at'
import { computeNextPushedAtFromContinuousPrefix } from '@/core/memory/compute-next-pushed-at'
import { selectMemoryItemsToPush } from '@/core/memory/select-memory-items-to-push'
import { requestTrialTokenForCloudNeed } from '@/application/auth/request-trial-token-for-cloud'
import { scheduleEmbeddingMaintenanceAfterCloudPull } from '@/application/memory/ensure-memory-embedding-maintenance'
import type {
  AccountSyncErrorCode,
  AuthConnectWebsiteResponse,
  AuthSignInResponse,
  AuthSignOutMode,
  AuthSignOutResponse,
  EnsureTrialTokenBackgroundResponse,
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
import { clampAlignProcessed, resolveAlignOpenTotal } from '@/core/identity/sync-align-progress'
import { bumpSessionEpoch, onSessionEpochBump } from '@/core/identity/session-epoch'
import {
  captureAccountSessionContext,
  shouldDiscardStaleEpochWrite,
  shouldDiscardStaleSessionWrite
} from '@/infrastructure/auth/session-epoch-guard'
import { shouldRevalidateAuthSession } from '@/infrastructure/auth/auth-validation-timestamp'
import { ensureDeviceSessionReady } from '@/infrastructure/auth/ensure-device-session-ready'
import { maybeEnqueueFormalSession401Remap } from '@/infrastructure/auth/formal-session-401-remap'
import { resolveAccountContext } from '@/infrastructure/data-service/account-context-service'
import { AccountContextHttpError } from '@/infrastructure/data-service/account-context-api-client'
import {
  clearTurnstileCaptchaRetryNeeded,
  isTurnstileCaptchaRetryNeeded
} from '@/infrastructure/auth/turnstile-token-provider'
import { getTurnstileCaptchaState } from '@/infrastructure/identity/turnstile-captcha-state-service'
import { TURNSTILE_CAPTCHA_BACKGROUND_COOLDOWN_MS } from '@/core/identity/turnstile-captcha-state'
import { probeWebsiteSignedIn } from '@/infrastructure/auth/website-auth-probe'
import { fetchAccountPreferredName } from '@/infrastructure/identity/account-profile-api-client'
import { getDeviceSession } from '@/infrastructure/identity/device-session-service'
import { getTrialTokenSession } from '@/infrastructure/identity/trial-token-session-service'
import {
  getAccountBinding,
  getOrCreateLocalProfile
} from '@/infrastructure/identity/local-profile-service'
import { buildNextPushBackoff, isPushBackoffActive } from '@/core/identity/sync-push-backoff'
import {
  countPendingBlockedByDeadLetters,
  mergePushDeadLetterEntry,
  reconcilePushDeadLetters,
  type PushDeadLetters
} from '@/core/identity/sync-push-dead-letter'
import {
  getSyncPrefs,
  patchSyncPrefs,
  setSyncPrefs
} from '@/infrastructure/identity/sync-prefs-service'
import { SyncPrefsSchema, type SyncPrefs } from '@/core/identity/sync-prefs'
import {
  patchSyncRuntime,
  settleSyncRuntimeSuccess
} from '@/infrastructure/identity/sync-runtime-service'
import {
  clearSubscriptionSnapshot,
  enforceSyncRequiresPro,
  isProActiveFromSnapshot
} from '@/infrastructure/identity/subscription-service'
import { FetchFailureError } from '@/infrastructure/logging/fetch-failure'
import {
  getPreferredNameSnapshot,
  setPreferredNameSnapshot
} from '@/infrastructure/data-service/account-context-service'
import { getPrivacyPrefs } from '@/infrastructure/identity/privacy-prefs-service'
import { hasAckedCurrentPrivacyNotice } from '@/core/identity/privacy-prefs'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'
import { memoryMediaRepository } from '@/infrastructure/indexeddb/memory-media-repository'
import { bookmarkNoteAnnotationRepository } from '@/infrastructure/indexeddb/bookmark-note-annotation-repository'
import { noteEntryRepository } from '@/infrastructure/indexeddb/note-entry-repository'
import {
  UserPreferenceLimitError,
  userPreferencesRepository
} from '@/infrastructure/indexeddb/user-preferences-repository'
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
import { DEVICE_SESSION_STORAGE_KEY } from '@/core/identity/device-session'
import {
  readChromeStorageSession,
  removeChromeStorageSession,
  writeChromeStorageSession
} from '@/infrastructure/storage/chrome-storage-session'
import { bumpMemoryVaultRevision } from '@/infrastructure/storage/memory-vault-revision-storage'
import {
  fetchRemoteSyncStatus,
  pullRemoteMemoryItems,
  replaceRemoteWithLocalItems
} from '@/infrastructure/messaging/memory-sync-api-client'
import {
  isPushAuthLinkageFailure,
  isTransientPushFailure,
  MemorySyncPushPartialTransientError,
  pushRemoteMemoryItemsResilient,
  type ResilientPushResult
} from '@/infrastructure/messaging/memory-sync-push-resilient'
import { ensureMemoryCloudSyncAlarm } from '@/infrastructure/sync/memory-cloud-sync-alarm'
import {
  finalizeDeviceLocalVaultPurge,
  finishSignOutSession,
  flushAccountExcerptsToCloud,
  parseCloudItems,
  requireAccessToken
} from '@/background/handlers/account-sync-shared'
import { enqueueAccountSessionMutation } from '@/infrastructure/auth/account-session-mutation-queue'

/**
 * SET_SYNC_ENABLED 与增量共用串行队列（mutex / promise chain）。
 * setEnabled 内部调增量走无锁版本，避免同队列死锁。
 */
let memorySyncLifecycleTail: Promise<unknown> = Promise.resolve()
/** 代际：每次 setEnabled 递增；换绑/关闭后旧增量不得回写 runtime/水位。 */
let memorySyncEnableEpoch = 0

// 会话代际变化（绑定/换号/退出等）同步作废在途增量写回，复用既有 generation 守卫
onSessionEpochBump(() => {
  memorySyncEnableEpoch += 1
})

function enqueueMemorySyncLifecycle<T>(task: () => Promise<T>): Promise<T> {
  const run = memorySyncLifecycleTail.then(task, task)
  memorySyncLifecycleTail = run.then(
    () => undefined,
    () => undefined
  )
  return run
}

/** 测试用：重置串行队列与代际（勿用于生产路径）。 */
export function resetMemorySyncLifecycleForTests(): void {
  memorySyncLifecycleTail = Promise.resolve()
  memorySyncEnableEpoch = 0
}

/** 增量 / 对齐写回前的代际捕获。 */
type MemorySyncGeneration = {
  accountIdAtStart: string
  epochAtStart: number
}

/** 增量结果回写前：绑定账号未变且代际仍有效（await 后再复检代际）。 */
async function isMemorySyncGenerationValid(
  accountIdAtStart: string,
  epochAtStart: number
): Promise<boolean> {
  if (epochAtStart !== memorySyncEnableEpoch) {
    return false
  }
  const binding = await getAccountBinding()
  if (epochAtStart !== memorySyncEnableEpoch) {
    return false
  }
  return Boolean(binding && binding.accountId === accountIdAtStart)
}

/**
 * 写回前守卫：失效则 info 日志并返回 true（调用方应中止，不得写 IDB/水位/runtime/alarm）。
 */
async function shouldDiscardStaleMemorySyncWrite(
  resource: string,
  generation: MemorySyncGeneration
): Promise<boolean> {
  if (await isMemorySyncGenerationValid(generation.accountIdAtStart, generation.epochAtStart)) {
    return false
  }
  logger.info('MemorySync', '同步代际/绑定已失效，丢弃写回', {
    resource,
    accountIdAtStart: generation.accountIdAtStart,
    epochAtStart: generation.epochAtStart,
    currentEpoch: memorySyncEnableEpoch
  })
  return true
}

/**
 * remap localProfile→账号桶；偏好并集超限时写 ASSET_MERGE_BLOCKED，不抛错拖垮摘录。
 * @returns preferenceMergeBlocked — true 时调用方须跳过当轮 asset；源偏好仍在 localProfile
 */
async function remapLocalProfileCatchingPreferenceLimit(params: {
  localProfileId: string
  accountId: string
  generation: MemorySyncGeneration
  /** shouldDiscardStaleMemorySyncWrite 的 resource 标签 */
  discardResource: string
}): Promise<{
  preferenceMergeBlocked: boolean
  remapped: boolean
  activeExcerptCount: number
}> {
  try {
    const result = await remapLocalProfileToAccountIfNoPendingExcerpts(
      params.localProfileId,
      params.accountId
    )
    return { preferenceMergeBlocked: false, ...result }
  } catch (remapError) {
    if (remapError instanceof UserPreferenceLimitError) {
      if (!(await shouldDiscardStaleMemorySyncWrite(params.discardResource, params.generation))) {
        await patchSyncPrefs({ assetPreferenceMergeBlocked: true })
      }
      logger.warn('MemorySync', 'remap 偏好并集超限，阻断 asset', {
        errorCode: 'ASSET_MERGE_BLOCKED',
        discardResource: params.discardResource
      })
      // remapped=false：超限时源偏好仍在 localProfile，调用方不得 purge 源桶
      return { preferenceMergeBlocked: true, remapped: false, activeExcerptCount: 0 }
    }
    throw remapError
  }
}

async function readSyncPrefsSafe(
  fallbackEnabled: boolean
): Promise<Awaited<ReturnType<typeof getSyncPrefs>>> {
  try {
    return await getSyncPrefs()
  } catch (error) {
    logger.warn('MemorySync', '读 syncPrefs 失败（兜底）', error)
    return { enabled: fallbackEnabled }
  }
}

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

/**
 * pull 确定性失败：整轮停、不放行 push（I3）。
 * 含 401 / 403 pro_required / 403 owner_mismatch；其它 403 同样整轮停（拿不准不放行）。
 */
function isPullDeterministicStopFailure(error: unknown): boolean {
  if (!(error instanceof FetchFailureError) || error.failureKind !== 'http') {
    return false
  }
  if (error.status === 401) {
    return true
  }
  if (error.status === 403) {
    return true
  }
  return false
}

/** pull 瞬时失败：5xx / 网络 / 超时 / 中止 → 可放行独立 push（I3）。 */
function isPullTransientFailure(error: unknown): boolean {
  if (!(error instanceof FetchFailureError)) {
    return false
  }
  if (
    error.failureKind === 'network' ||
    error.failureKind === 'timeout' ||
    error.failureKind === 'aborted'
  ) {
    return true
  }
  if (error.failureKind === 'http' && error.status != null && error.status >= 500) {
    return true
  }
  return false
}

/** 合并死信并可选清退避后写回 syncPrefs（物理移除 backoff / 缺失水位键）。 */
async function persistSyncPrefsAfterPush(input: {
  base: SyncPrefs
  lastPulledAt: string | undefined
  lastPushedAt: string | undefined
  pushDeadLetters: PushDeadLetters | undefined
  clearBackoff: boolean
}): Promise<SyncPrefs> {
  const next: SyncPrefs = { ...input.base }
  if (input.lastPulledAt) {
    next.lastPulledAt = input.lastPulledAt
  } else {
    delete next.lastPulledAt
  }
  if (input.lastPushedAt) {
    next.lastPushedAt = input.lastPushedAt
  } else {
    delete next.lastPushedAt
  }
  if (input.pushDeadLetters && Object.keys(input.pushDeadLetters).length > 0) {
    next.pushDeadLetters = input.pushDeadLetters
  } else {
    delete next.pushDeadLetters
  }
  if (input.clearBackoff) {
    delete next.pushBackoff
  }
  const parsed = SyncPrefsSchema.parse(next)
  await setSyncPrefs(parsed)
  return parsed
}

/** 将弹性 push 隔离结果并入死信表。 */
function applyIsolatedToDeadLetters(
  existing: PushDeadLetters | undefined,
  isolated: ResilientPushResult['isolated'],
  nowIso: string
): PushDeadLetters | undefined {
  if (isolated.length === 0) {
    return existing
  }
  const next: PushDeadLetters = { ...(existing ?? {}) }
  for (const item of isolated) {
    next[item.id] = mergePushDeadLetterEntry(next[item.id], {
      reason: item.reason,
      updatedAtAtFailure: item.updatedAt,
      nowIso
    })
  }
  return next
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

  // 已有 device 会话：幂等成功（残留匿名由启动 clearLegacy / probe 清掉）
  const existingDevice = await getDeviceSession()
  if (existingDevice?.userId) {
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
      // handoff 写 device session；有 userId 即接通成功
      if (DEVICE_SESSION_STORAGE_KEY in changes) {
        const nextDevice = changes[DEVICE_SESSION_STORAGE_KEY]?.newValue
        if (
          nextDevice &&
          typeof nextDevice === 'object' &&
          nextDevice !== null &&
          'userId' in nextDevice
        ) {
          finish({ ok: true, path })
          return
        }
      }
      // 迁移窗：旧 auth_session 仍可能被写入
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
 * 批 D：GoTrue 匿名试用已退役；被动接通入口保留为 no-op（调用方仍可 await）。
 */
export async function maybePassiveConnectWebsiteAccount(): Promise<void> {
  return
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
export async function handleGetSyncStatus(options?: {
  includeRemote?: boolean
}): Promise<GetSyncStatusResponse> {
  const includeRemote = options?.includeRemote !== false
  const startedAt = flowStart('MemorySync', 'GET_SYNC_STATUS', { includeRemote })
  try {
    const [binding, syncPrefs, profile, privacyPrefs] = await Promise.all([
      getAccountBinding(),
      getSyncPrefs(),
      getOrCreateLocalProfile(),
      getPrivacyPrefs()
    ])
    const privacyNoticeAcked = hasAckedCurrentPrivacyNotice(privacyPrefs)

    // 单事务单游标聚合；syncable/bookmarkNote 不含软删；pending 含待推软删且 > 水位
    const sameOwnerAsLocal = Boolean(binding) && binding!.accountId === profile.localProfileId
    const accountAgg = binding
      ? await memoryItemRepository.aggregateOwnerSyncCounts(
          binding.accountId,
          syncPrefs.lastPushedAt ? { lastPushedAt: syncPrefs.lastPushedAt } : {}
        )
      : { total: 0, syncable: 0, pendingPush: 0, bookmarkNote: 0, oldestPendingUpdatedAt: null }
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

    // 待上云：仅账号 owner 桶；扣减仍挡住的死信（诚实：下一轮不会推）
    const deadLetterBlocked = countPendingBlockedByDeadLetters(
      syncPrefs.pushDeadLetters,
      syncPrefs.lastPushedAt
    )
    const pendingPushCount = binding ? Math.max(0, accountAgg.pendingPush - deadLetterBlocked) : 0
    const pushDeadLetterCount = syncPrefs.pushDeadLetters
      ? Object.keys(syncPrefs.pushDeadLetters).length
      : 0

    // localProfile 可云同步摘录（与账号同 owner 时不计第二份）
    const localProfileSyncableCount = sameOwnerAsLocal ? 0 : localProfileAgg.syncable

    // 本机可云同步摘录数（两桶去重；兼容字段）
    const localSyncableCount = accountAgg.syncable + localProfileSyncableCount

    // deprecated 存在计数（两桶 clues.note；不作退出分支）
    const bookmarkNoteCount =
      accountAgg.bookmarkNote + (sameOwnerAsLocal ? 0 : localProfileAgg.bookmarkNote)

    // 亲写偏好 / 附注 / ready 图：仅账号 + localProfile；孤儿不计；远端失败仍返回
    const preferenceOwnerIdsForCount = binding
      ? sameOwnerAsLocal
        ? [binding.accountId]
        : [binding.accountId, profile.localProfileId]
      : [profile.localProfileId]
    const mediaOwnerIdsForCount = preferenceOwnerIdsForCount
    const assetLastPushedAt = syncPrefs.assetLastPushedAt
    const assetBlocked = syncPrefs.assetPreferenceMergeBlocked === true

    const needLocalProfileAssetCounts = !binding || !sameOwnerAsLocal
    // 存量 clues.note 未回填时只读合成进 pending / localOnly（零写；与回填同过滤）
    const needAccountNoteSynth = Boolean(binding) && accountAgg.bookmarkNote > 0
    const needLocalProfileNoteSynth =
      needLocalProfileAssetCounts && localProfileAgg.bookmarkNote > 0

    const [
      orphanSummary,
      preferenceOwnerIds,
      preferenceCounts,
      accountPrefForSync,
      accountNotesAll,
      localProfileNotesRows,
      accountNoteEntriesAll,
      localProfileNoteEntriesRows,
      ownerItemsForMediaAndNotes
    ] = await Promise.all([
      summarizeOrphanOwnerBuckets(),
      userPreferencesRepository.listDistinctOwnerIds(),
      Promise.all(
        preferenceOwnerIdsForCount.map(ownerId => userPreferencesRepository.countByOwner(ownerId))
      ),
      // 账号桶偏好 pending 用 getForSync（含最新墓碑）；未登录无账号桶
      binding ? userPreferencesRepository.getForSync(binding.accountId) : Promise.resolve(null),
      binding
        ? bookmarkNoteAnnotationRepository.listByOwner(binding.accountId, {
            includeDeleted: true
          })
        : Promise.resolve([]),
      needLocalProfileAssetCounts
        ? bookmarkNoteAnnotationRepository.listByOwner(profile.localProfileId, {
            includeDeleted: true
          })
        : Promise.resolve([]),
      binding
        ? noteEntryRepository.listByOwner(binding.accountId, { includeDeleted: true })
        : Promise.resolve([]),
      needLocalProfileAssetCounts
        ? noteEntryRepository.listByOwner(profile.localProfileId, { includeDeleted: true })
        : Promise.resolve([]),
      // 只读：两桶条目一次扫描 → ready 图 + 未回填附注合成
      Promise.all(
        mediaOwnerIdsForCount.map(async ownerId => {
          const items = await memoryItemRepository.listAllByOwnerId(ownerId)
          return { ownerId, items }
        })
      )
    ])

    const liveExcerpts = ownerItemsForMediaAndNotes.flatMap(({ items }) =>
      items.filter(item => item.type === 'text_excerpt')
    )
    const readyImageCount = await memoryMediaRepository.countDistinctReadySha256ForItems(
      liveExcerpts.map(item => ({ ownerId: item.ownerId, id: item.id }))
    )

    // deprecated 存在计数（两桶亲写偏好）
    const localOnlyPreferenceCount = preferenceCounts.reduce((sum, n) => sum + n, 0)

    // localProfile 偏好：复用 preferenceCounts，省一次 IDB 读
    const localProfilePrefIndex = preferenceOwnerIdsForCount.indexOf(profile.localProfileId)
    const localProfilePrefAlive =
      localProfilePrefIndex >= 0 ? (preferenceCounts[localProfilePrefIndex] ?? 0) : 0

    const accountNoteExistingKeys = new Set(accountNotesAll.map(row => row.urlKey))
    const accountSynthNotes =
      needAccountNoteSynth && binding
        ? synthesizeUnbackfilledBookmarkNotes({
            ownerId: binding.accountId,
            items:
              ownerItemsForMediaAndNotes.find(pair => pair.ownerId === binding.accountId)?.items ??
              [],
            existingUrlKeys: accountNoteExistingKeys
          })
        : []

    const localProfileNotesAlive = needLocalProfileAssetCounts
      ? localProfileNotesRows.filter(row => !isBookmarkNoteTombstone(row)).length
      : 0
    const localProfileNoteExistingKeys = new Set(localProfileNotesRows.map(row => row.urlKey))
    const localProfileSynthNotes = needLocalProfileNoteSynth
      ? synthesizeUnbackfilledBookmarkNotes({
          ownerId: profile.localProfileId,
          items:
            ownerItemsForMediaAndNotes.find(pair => pair.ownerId === profile.localProfileId)
              ?.items ?? [],
          existingUrlKeys: localProfileNoteExistingKeys
        })
      : []

    // 账号桶 asset pending（未登录 → 0；与摘录 pending 同纪律）
    const pendingPreferenceCount = binding
      ? countPendingPreference({
          row: accountPrefForSync,
          assetLastPushedAt,
          blocked: assetBlocked
        })
      : 0
    // 合成行必未上云：勿并入 countPending（updatedAt=书签时可能 ≤ 水位漏报）
    // 过渡期：时间轴 pending 并入 pendingBookmarkNoteCount（同 asset 通道，不另开字段）
    const pendingBookmarkNoteCount = binding
      ? countPendingBookmarkNotes({
          rows: accountNotesAll,
          assetLastPushedAt
        }) +
        countPendingNoteEntries({
          rows: accountNoteEntriesAll,
          assetLastPushedAt
        }) +
        accountSynthNotes.length
      : 0

    // localProfile 残留恒 localOnly；同 owner 时并入账号 pending、此处为 0
    // 未登录：偏好/附注挂 localProfile → 全部 localOnly（无账号 pending 通道）
    const localProfilePreferenceCount = needLocalProfileAssetCounts ? localProfilePrefAlive : 0
    const localProfileBookmarkNoteCount = needLocalProfileAssetCounts
      ? localProfileNotesAlive +
        countPendingNoteEntries({
          rows: localProfileNoteEntriesRows,
          assetLastPushedAt: null
        }) +
        localProfileSynthNotes.length
      : 0

    // 清设备：活跃条目为 0 时，偏好 / 附注 / 孤儿桶残留仍可清（不改退出计数构成）
    const keptOwnerIds = new Set<string>([profile.localProfileId])
    if (binding) {
      keptOwnerIds.add(binding.accountId)
    }
    const hasKeptOwnerPreferences = preferenceOwnerIds.some(id => keptOwnerIds.has(id))
    // 两桶含墓碑（与 purgeOwnerLocalData / 偏好孤儿桶一致）；needLocal=false 时 rows=[]
    const hasClearableLocalResidue =
      orphanSummary.orphanBucketCount > 0 ||
      hasKeptOwnerPreferences ||
      accountNotesAll.length > 0 ||
      localProfileNotesRows.length > 0 ||
      accountNoteEntriesAll.length > 0 ||
      localProfileNoteEntriesRows.length > 0

    const localFields = {
      syncEnabled: syncPrefs.enabled,
      localCount,
      accountOwnerCount: binding ? accountOwnerCount : 0,
      localProfileOwnerCount,
      privacyNoticeAcked,
      pendingPushCount,
      localSyncableCount,
      localProfileSyncableCount,
      bookmarkNoteCount,
      localOnlyPreferenceCount,
      pendingPreferenceCount,
      pendingBookmarkNoteCount,
      localProfilePreferenceCount,
      localProfileBookmarkNoteCount,
      readyImageCount,
      hasClearableLocalResidue,
      ...(syncPrefs.lastPulledAt ? { lastPulledAt: syncPrefs.lastPulledAt } : {}),
      ...(syncPrefs.lastPushedAt ? { lastPushedAt: syncPrefs.lastPushedAt } : {}),
      ...(assetBlocked ? { assetPreferenceMergeBlocked: true as const } : {}),
      ...(pushDeadLetterCount > 0 ? { pushDeadLetterCount } : {})
    } as const

    if (!binding) {
      flowOk('MemorySync', 'GET_SYNC_STATUS', startedAt, {
        signedIn: false,
        includeRemote,
        localCount,
        pendingPushCount,
        localSyncableCount,
        localProfileSyncableCount,
        pendingPreferenceCount,
        pendingBookmarkNoteCount,
        localProfilePreferenceCount,
        localProfileBookmarkNoteCount,
        readyImageCount
      })
      return {
        ok: true,
        signedIn: false,
        remoteCount: 0,
        latestRemoteUpdatedAt: null,
        ...localFields
      }
    }

    // Settings 本机计数路径：跳过云端，调用方保留既有 remoteCount
    if (!includeRemote) {
      flowOk('MemorySync', 'GET_SYNC_STATUS', startedAt, {
        signedIn: true,
        includeRemote: false,
        remoteSkipped: true,
        localCount,
        pendingPushCount,
        localSyncableCount,
        localProfileSyncableCount,
        pendingPreferenceCount,
        pendingBookmarkNoteCount,
        localProfilePreferenceCount,
        localProfileBookmarkNoteCount,
        readyImageCount
      })
      return {
        ok: true,
        signedIn: true,
        remoteCount: 0,
        latestRemoteUpdatedAt: null,
        remoteSkipped: true,
        ...localFields,
        accountOwnerCount
      }
    }

    const token = await requireAccessToken()
    if (!token) {
      // 远端未知：仍返回本机计数，不整包失败
      flowOk('MemorySync', 'GET_SYNC_STATUS', startedAt, {
        signedIn: true,
        remoteStatusUnknown: true,
        localCount,
        pendingPushCount,
        localSyncableCount,
        localProfileSyncableCount,
        pendingPreferenceCount,
        pendingBookmarkNoteCount,
        localProfilePreferenceCount,
        localProfileBookmarkNoteCount,
        readyImageCount
      })
      return {
        ok: true,
        signedIn: true,
        remoteCount: 0,
        latestRemoteUpdatedAt: null,
        remoteStatusUnknown: true,
        ...localFields,
        accountOwnerCount
      }
    }

    try {
      const remote = await fetchRemoteSyncStatus(token.accessToken)

      flowOk('MemorySync', 'GET_SYNC_STATUS', startedAt, {
        localCount,
        remoteCount: remote.remoteCount,
        privacyNoticeAcked,
        pendingPushCount,
        localSyncableCount,
        localProfileSyncableCount,
        pendingPreferenceCount,
        pendingBookmarkNoteCount,
        localProfilePreferenceCount,
        localProfileBookmarkNoteCount,
        readyImageCount
      })

      return {
        ok: true,
        signedIn: true,
        remoteCount: remote.remoteCount,
        latestRemoteUpdatedAt: remote.latestUpdatedAt,
        ...localFields,
        accountOwnerCount
      }
    } catch (remoteError) {
      // 远端 401：收敛到既有 device_invalid 协调者；不清登录于网络不确定
      await maybeEnqueueFormalSession401Remap(remoteError)
      // 远端探测失败：本机计数（含 asset pending / ready 图）仍可用
      flowOk('MemorySync', 'GET_SYNC_STATUS', startedAt, {
        signedIn: true,
        remoteStatusUnknown: true,
        localCount,
        pendingPushCount,
        localSyncableCount,
        localProfileSyncableCount,
        pendingPreferenceCount,
        pendingBookmarkNoteCount,
        localProfilePreferenceCount,
        localProfileBookmarkNoteCount,
        readyImageCount,
        remoteError: remoteError instanceof Error ? remoteError.message : String(remoteError)
      })
      return {
        ok: true,
        signedIn: true,
        remoteCount: 0,
        latestRemoteUpdatedAt: null,
        remoteStatusUnknown: true,
        ...localFields,
        accountOwnerCount
      }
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

/**
 * 写同步进度到 runtime（失败只 warn，不拖垮同步主路径）。
 * 计数字段为本阶段原始 processed/total，禁止 continuum 折算。
 */
async function reportMemorySyncProgress(
  patch: Parameters<typeof patchSyncRuntime>[0],
  options?: Parameters<typeof patchSyncRuntime>[1]
): Promise<void> {
  try {
    await patchSyncRuntime(patch, options)
  } catch (error) {
    logger.warn('MemorySync', '同步进度写入失败（不影响主路径）', error)
  }
}

/** 成功落定 idle（失败只 warn，避免未 catch 的 settle 拒绝冒泡）。 */
async function settleMemorySyncRuntimeSuccessSafe(): Promise<void> {
  try {
    await settleSyncRuntimeSuccess()
  } catch (error) {
    logger.warn('MemorySync', '同步成功落定 runtime 失败', {
      errorName: error instanceof Error ? error.name : typeof error
    })
  }
}

/** 关键路径写 runtime（失败归因；调用方决定是否继续）。 */
async function patchMemorySyncRuntimeSafe(
  patch: Parameters<typeof patchSyncRuntime>[0],
  options?: Parameters<typeof patchSyncRuntime>[1],
  logLabel = '同步 runtime 写入失败'
): Promise<boolean> {
  try {
    await patchSyncRuntime(patch, options)
    return true
  } catch (error) {
    logger.warn('MemorySync', logLabel, {
      errorName: error instanceof Error ? error.name : typeof error
    })
    return false
  }
}

/**
 * 增量段开段：写本阶段原始计数。
 * knownWorkTotal>0 → 0/total（立刻 counted 出条）；
 * knownWorkTotal===0（本段确认无活）→ 不清阶段专名挂起，只清计数；
 * knownWorkTotal===null（分母尚未知）→ 短暂 unknown：清计数 + 标 phase（UI 用通用「正在同步…」）。
 */
async function reportCountedSegmentOpen(
  phase: 'pull' | 'push' | 'asset',
  knownWorkTotal: number | null
): Promise<{ processed: number; total: number } | null> {
  if (knownWorkTotal != null && knownWorkTotal > 0) {
    const open = { processed: 0, total: knownWorkTotal }
    await reportMemorySyncProgress({
      progressPhase: phase,
      progressProcessed: open.processed,
      progressTotal: open.total
    })
    return open
  }
  if (knownWorkTotal === 0) {
    // 本段无活：禁止挂 pull/push 阶段名；清计数等 settle 收起
    await reportMemorySyncProgress({}, { clearProgressCounts: true })
    return null
  }
  // 分母未知短暂窗：禁止合成 0/SCALE 或 0/1；只标阶段供日志，UI 未知段走通用文案
  await reportMemorySyncProgress({ progressPhase: phase }, { clearProgressCounts: true })
  return null
}

/** 增量段检查点：本阶段原始 processed/total。 */
async function reportCountedSegmentCheckpoint(
  phase: 'pull' | 'push' | 'asset',
  segmentProcessed: number,
  segmentTotal: number
): Promise<void> {
  if (!(segmentTotal > 0)) {
    return
  }
  await reportMemorySyncProgress({
    progressPhase: phase,
    progressProcessed: clampAlignProcessed(segmentProcessed, segmentTotal),
    progressTotal: segmentTotal
  })
}

/** 对齐段检查点：本阶段原始 processed/total。 */
async function reportAlignSegmentCheckpoint(
  phase: 'align_local' | 'align_remote' | 'align_merge',
  alignProcessed: number,
  alignTotal: number
): Promise<void> {
  if (!(alignTotal > 0)) {
    return
  }
  await reportMemorySyncProgress({
    progressPhase: phase,
    progressProcessed: clampAlignProcessed(alignProcessed, alignTotal),
    progressTotal: alignTotal
  })
}

/** SET_SYNC_ENABLED：入队串行；与增量共用生命周期队列。 */
export function handleSetSyncEnabled(enabled: boolean): Promise<SetSyncEnabledResponse> {
  return enqueueMemorySyncLifecycle(() => handleSetSyncEnabledUnlocked(enabled))
}

/**
 * SET_SYNC_ENABLED 无锁实现（已在串行队列内）。
 * 开启：对齐提交前不写 enabled=true；提交点=对齐末尾 patch / 两边皆空显式 patch；
 * 再挂 alarm，再跑增量（无锁版）。关闭：写 enabled=false 后清 alarm。
 */
async function handleSetSyncEnabledUnlocked(enabled: boolean): Promise<SetSyncEnabledResponse> {
  const startedAt = flowStart('MemorySync', 'SET_SYNC_ENABLED', { enabled })
  /** 对齐已提交且 alarm 已挂：增量失败也保开；catch 不得再 failOpen。 */
  let alignmentCommitted = false
  /** 已写 running：门禁阶段抛错不得污染 runtime。 */
  let runtimeStarted = false
  /** 增量已成功写 idle：后续抛错不得覆写 error。 */
  let incrementalSucceeded = false
  // 每次 setEnabled 递增代际，作废进行中旧增量的回写资格
  memorySyncEnableEpoch += 1
  const epochAtStart = memorySyncEnableEpoch
  let generation: MemorySyncGeneration | null = null

  try {
    const binding = await getAccountBinding()
    if (!binding) {
      return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
    }
    generation = { accountIdAtStart: binding.accountId, epochAtStart }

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

    if (!enabled) {
      // 关闭：先持久化 enabled=false；alarm 清失败则回滚，避免 SW 关 UI 开
      if (await shouldDiscardStaleMemorySyncWrite('set_enabled_off_prefs', generation)) {
        return { ok: false, errorCode: 'SYNC_PREFS_UPDATE_FAILED', error: 'generation_invalidated' }
      }
      const syncPrefs = await patchSyncPrefs({ enabled: false })
      try {
        if (await shouldDiscardStaleMemorySyncWrite('set_enabled_off_alarm', generation)) {
          return {
            ok: false,
            errorCode: 'SYNC_PREFS_UPDATE_FAILED',
            error: 'generation_invalidated'
          }
        }
        await ensureMemoryCloudSyncAlarm(false)
      } catch (alarmError) {
        logger.warn('MemorySync', '关闭同步清 alarm 失败，回滚 enabled', alarmError)
        try {
          if (!(await shouldDiscardStaleMemorySyncWrite('set_enabled_off_rollback', generation))) {
            await patchSyncPrefs({ enabled: true })
          }
        } catch (rollbackError) {
          logger.warn('MemorySync', '关闭同步回滚 enabled 失败', rollbackError)
        }
        return {
          ok: false,
          errorCode: 'SYNC_PREFS_UPDATE_FAILED',
          ...(alarmError instanceof Error ? { error: alarmError.message } : {})
        }
      }
      flowOk('MemorySync', 'SET_SYNC_ENABLED', startedAt, { enabled: false })
      return {
        ok: true,
        syncPrefs,
        localCount: 0,
        remoteCount: 0
      }
    }

    // 开启：对齐 + 紧跟增量共用同一 running 周期（中间不写 idle）
    // 对齐提交前不写 enabled=true（SW 被杀时保持 false、alarm 不挂）
    // 先读 status 再写 running+counted 同帧，避免首帧「正在同步…」无条。
    if (await shouldDiscardStaleMemorySyncWrite('set_enabled_runtime_start', generation)) {
      return { ok: false, errorCode: 'SYNC_PREFS_UPDATE_FAILED', error: 'generation_invalidated' }
    }

    // 对齐提交前失败 → failOpen：关回开关、清 alarm、runtime error（代际失效则不回滚新账号）
    // 失败保留 progress*（若已写入）以便状态行停在真实位置
    const failOpen = async (
      errorCode: AccountSyncErrorCode,
      error?: string
    ): Promise<SetSyncEnabledResponse> => {
      if (await shouldDiscardStaleMemorySyncWrite('set_enabled_fail_open', generation!)) {
        return { ok: false, errorCode, error: error ?? 'generation_invalidated' }
      }
      await patchSyncPrefs({ enabled: false })
      await ensureMemoryCloudSyncAlarm(false)
      await patchSyncRuntime(
        { state: 'error', lastErrorCode: errorCode },
        { clearStartedAt: true, clearLastCompletedAt: true }
      )
      return {
        ok: false,
        errorCode,
        ...(error ? { error } : {})
      }
    }

    const statusBefore = await handleGetSyncStatus()
    if (!statusBefore.ok) {
      return {
        ok: false,
        errorCode: statusBefore.errorCode,
        ...(statusBefore.error ? { error: statusBefore.error } : {})
      }
    }
    // 远端未知不得误判两边皆空或本机盖云
    if (statusBefore.remoteStatusUnknown) {
      return { ok: false, errorCode: 'SYNC_STATUS_FAILED', error: 'remote_status_unknown' }
    }

    const runningStartedAt = new Date().toISOString()

    if (statusBefore.localCount > 0 && statusBefore.remoteCount === 0) {
      // 对齐段 counted：开段并集=本机条数；与 running 同写
      const alignTotal = resolveAlignOpenTotal({
        branch: 'align_local',
        localCount: statusBefore.localCount,
        remoteCount: statusBefore.remoteCount
      })
      await patchSyncRuntime(
        {
          state: 'running',
          startedAt: runningStartedAt,
          progressPhase: 'align_local',
          progressProcessed: 0,
          progressTotal: alignTotal
        },
        { clearLastErrorCode: true }
      )
      runtimeStarted = true
      const replaced = await handleSyncReplaceWithLocal(generation, {
        alignProgressTotal: alignTotal
      })
      if (!replaced.ok) {
        return failOpen(replaced.errorCode, replaced.error)
      }
    } else if (statusBefore.localCount === 0 && statusBefore.remoteCount > 0) {
      // 开段并集=云端条数；与 running 同写
      const alignTotal = resolveAlignOpenTotal({
        branch: 'align_remote',
        localCount: statusBefore.localCount,
        remoteCount: statusBefore.remoteCount
      })
      await patchSyncRuntime(
        {
          state: 'running',
          startedAt: runningStartedAt,
          progressPhase: 'align_remote',
          progressProcessed: 0,
          progressTotal: alignTotal
        },
        { clearLastErrorCode: true }
      )
      runtimeStarted = true
      const replaced = await handleSyncReplaceWithRemote(generation, {
        alignProgressTotal: alignTotal
      })
      if (!replaced.ok) {
        return failOpen(replaced.errorCode, replaced.error)
      }
    } else if (statusBefore.localCount > 0 && statusBefore.remoteCount > 0) {
      // 开段并集上界=local+remote；与 running 同写
      const alignTotal = resolveAlignOpenTotal({
        branch: 'align_merge',
        localCount: statusBefore.localCount,
        remoteCount: statusBefore.remoteCount
      })
      await patchSyncRuntime(
        {
          state: 'running',
          startedAt: runningStartedAt,
          progressPhase: 'align_merge',
          progressProcessed: 0,
          progressTotal: alignTotal
        },
        { clearLastErrorCode: true }
      )
      runtimeStarted = true
      const merged = await handleSyncMergeLocalAndRemote(generation, {
        alignProgressTotal: alignTotal
      })
      if (!merged.ok) {
        return failOpen(merged.errorCode, merged.error)
      }
    } else {
      // 两边皆空：仅阶段（无合成分母）；落定走 settle（无计数可直接清）
      if (await shouldDiscardStaleMemorySyncWrite('set_enabled_empty_both_prefs', generation)) {
        return { ok: false, errorCode: 'SYNC_PREFS_UPDATE_FAILED', error: 'generation_invalidated' }
      }
      await patchSyncRuntime(
        {
          state: 'running',
          startedAt: runningStartedAt,
          progressPhase: 'pull'
        },
        { clearLastErrorCode: true, clearProgressCounts: true }
      )
      runtimeStarted = true
      await patchSyncPrefs({ enabled: true })
    }

    // 摘录对齐之后、asset 首对齐之前：统一 remap localProfile（含双边皆空仅有偏好）
    // 超限走 ASSET_MERGE_BLOCKED：跳过 align，保留阻断态，不推进 asset 水位
    let assetRemapBlocked = false
    let assetAlignAttempted = false
    if (!(await shouldDiscardStaleMemorySyncWrite('set_enabled_asset_remap', generation))) {
      const profileForAsset = await getOrCreateLocalProfile()
      const remapResult = await remapLocalProfileCatchingPreferenceLimit({
        localProfileId: profileForAsset.localProfileId,
        accountId: binding.accountId,
        generation,
        discardResource: 'set_enabled_asset_remap_limit'
      })
      if (remapResult.preferenceMergeBlocked) {
        assetRemapBlocked = true
        assetAlignAttempted = true
      }
    }

    // 亲写偏好 asset 四象限（失败不回滚摘录/开关；超限阻断仅记状态）
    // 重新取 token 后须 token.userId === binding.accountId，且代际仍有效
    // asset 失败：本轮单次尝试、不紧循环重试；落定后写 runtime error（部分失败），禁止冒充全成功
    const assetGeneration = generation!
    let assetPartialFailureCode: string | null = null
    if (
      !assetRemapBlocked &&
      !(await shouldDiscardStaleMemorySyncWrite('set_enabled_asset_token', assetGeneration))
    ) {
      const assetToken = await requireAccessToken()
      if (
        assetToken &&
        assetToken.userId === binding.accountId &&
        (await isMemorySyncGenerationValid(
          assetGeneration.accountIdAtStart,
          assetGeneration.epochAtStart
        ))
      ) {
        assetAlignAttempted = true
        const assetAlign = await alignPreferenceAssets({
          accessToken: assetToken.accessToken,
          ownerId: binding.accountId,
          isGenerationValid: () =>
            isMemorySyncGenerationValid(
              assetGeneration.accountIdAtStart,
              assetGeneration.epochAtStart
            )
        })
        if (!assetAlign.ok) {
          assetPartialFailureCode = assetAlign.errorCode
          logger.warn('MemorySync', 'SET_SYNC_ENABLED 后 asset 对齐未完成（摘录已提交）', {
            errorCode: assetAlign.errorCode,
            error: assetAlign.error ?? null
          })
        }
      } else if (assetToken && assetToken.userId !== binding.accountId) {
        logger.info('MemorySync', 'SET_SYNC_ENABLED asset 段 token/账号不一致，中止 asset', {
          tokenUserId: assetToken.userId,
          bindingAccountId: binding.accountId
        })
      }
    }

    // 先挂 alarm，成功后再置 alignmentCommitted；alarm 失败不得保开无 alarm
    if (await shouldDiscardStaleMemorySyncWrite('set_enabled_alarm_on', generation)) {
      return { ok: false, errorCode: 'SYNC_PREFS_UPDATE_FAILED', error: 'generation_invalidated' }
    }
    await ensureMemoryCloudSyncAlarm(true)
    alignmentCommitted = true

    // 紧跟增量（无锁）；本轮已跑过 asset 对齐则跳过同秒重复拉推。
    // carryProgress：对齐段 counted 延续到增量 pull，避免中途条消失。
    // asset 已失败：禁止增量 settle 写 lastCompletedAt（否则会冒充全成功，且与 UI 读竞态）。
    const incremental = await handleIncrementalMemorySyncUnlocked({
      skipPreferenceAssetSync: assetAlignAttempted,
      carryProgress: true,
      skipSettleOnSuccess: Boolean(assetPartialFailureCode)
    })
    if (!incremental.ok) {
      flowOk('MemorySync', 'SET_SYNC_ENABLED', startedAt, {
        enabled: true,
        incrementalFailed: true,
        incrementalErrorCode: incremental.errorCode,
        assetPartialFailure: assetPartialFailureCode
      })
      const statusAfterFail = await handleGetSyncStatus()
      return {
        ok: true,
        syncPrefs: await readSyncPrefsSafe(true),
        localCount: statusAfterFail.ok ? statusAfterFail.localCount : 0,
        remoteCount: statusAfterFail.ok ? statusAfterFail.remoteCount : 0
      }
    }
    incrementalSucceeded = true

    // 摘录增量已成功但 asset 首对齐失败：落定 error，清完成时间，禁止冒充全成功
    if (assetPartialFailureCode) {
      await patchMemorySyncRuntimeSafe(
        {
          state: 'error',
          lastErrorCode: 'SYNC_INCREMENTAL_FAILED'
        },
        { clearStartedAt: true, clearLastCompletedAt: true },
        'asset 部分失败写 runtime 失败'
      )
      flowOk('MemorySync', 'SET_SYNC_ENABLED', startedAt, {
        enabled: true,
        assetPartialFailure: assetPartialFailureCode
      })
      const statusAfterAssetFail = await handleGetSyncStatus()
      return {
        ok: true,
        syncPrefs: await readSyncPrefsSafe(true),
        localCount: statusAfterAssetFail.ok ? statusAfterAssetFail.localCount : 0,
        remoteCount: statusAfterAssetFail.ok ? statusAfterAssetFail.remoteCount : 0
      }
    }

    const status = await handleGetSyncStatus()
    if (!status.ok) {
      flowOk('MemorySync', 'SET_SYNC_ENABLED', startedAt, {
        enabled: true,
        statusReadFailed: true,
        statusErrorCode: status.errorCode
      })
      return {
        ok: true,
        syncPrefs: await readSyncPrefsSafe(true),
        localCount: 0,
        remoteCount: 0
      }
    }

    flowOk('MemorySync', 'SET_SYNC_ENABLED', startedAt, {
      enabled,
      localCount: status.localCount,
      remoteCount: status.remoteCount
    })

    return {
      ok: true,
      syncPrefs: await readSyncPrefsSafe(true),
      localCount: status.localCount,
      remoteCount: status.remoteCount
    }
  } catch (error) {
    flowFail('MemorySync', 'SET_SYNC_ENABLED', startedAt, error)
    if (incrementalSucceeded) {
      // 增量已成功：保留 idle+lastCompletedAt；不得覆写 error
      return {
        ok: true,
        syncPrefs: await readSyncPrefsSafe(true),
        localCount: 0,
        remoteCount: 0
      }
    }
    if (enabled && alignmentCommitted) {
      try {
        if (
          generation &&
          !(await shouldDiscardStaleMemorySyncWrite('set_enabled_catch_after_align', generation))
        ) {
          await patchSyncRuntime(
            {
              state: 'error',
              lastErrorCode: 'SYNC_PREFS_UPDATE_FAILED'
            },
            { clearStartedAt: true, clearLastCompletedAt: true }
          )
        }
      } catch (runtimeError) {
        logger.warn('MemorySync', '对齐后异常写 runtime 失败', runtimeError)
      }
      return {
        ok: true,
        syncPrefs: await readSyncPrefsSafe(true),
        localCount: 0,
        remoteCount: 0
      }
    }
    if (enabled && !alignmentCommitted && runtimeStarted) {
      try {
        if (
          generation &&
          !(await shouldDiscardStaleMemorySyncWrite('set_enabled_catch_rollback', generation))
        ) {
          await patchSyncPrefs({ enabled: false })
          await ensureMemoryCloudSyncAlarm(false)
          await patchSyncRuntime(
            {
              state: 'error',
              lastErrorCode: 'SYNC_PREFS_UPDATE_FAILED'
            },
            { clearStartedAt: true, clearLastCompletedAt: true }
          )
        }
      } catch (rollbackError) {
        logger.warn('MemorySync', '对齐前提交失败回滚异常', rollbackError)
      }
    }
    // 门禁读阶段（binding/Pro/privacy）抛错且尚未写 running：不污染 runtime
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
export async function handleSyncMergeLocalAndRemote(
  generation?: MemorySyncGeneration,
  progress?: { alignProgressTotal: number }
): Promise<
  | { ok: true; mergedCount: number; backupId: string }
  | { ok: false; errorCode: AccountSyncErrorCode; error?: string }
> {
  const startedAt = flowStart('MemorySync', 'SYNC_MERGE_LOCAL_REMOTE')
  const alignTotal = progress?.alignProgressTotal
  try {
    const [binding, profile, token] = await Promise.all([
      getAccountBinding(),
      getOrCreateLocalProfile(),
      requireAccessToken()
    ])
    if (!binding || !token) {
      return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
    }
    const gen: MemorySyncGeneration = generation ?? {
      accountIdAtStart: binding.accountId,
      epochAtStart: memorySyncEnableEpoch
    }
    if (binding.accountId !== gen.accountIdAtStart) {
      return { ok: false, errorCode: 'SYNC_MERGE_FAILED', error: 'generation_invalidated' }
    }

    const remoteStatus = await fetchRemoteSyncStatus(token.accessToken)
    if (await shouldDiscardStaleMemorySyncWrite('sync_merge_remap', gen)) {
      return { ok: false, errorCode: 'SYNC_MERGE_FAILED', error: 'generation_invalidated' }
    }
    // 偏好超限只记阻断态；merge 本路径不跑 asset，摘录对齐照常
    await remapLocalProfileCatchingPreferenceLimit({
      localProfileId: profile.localProfileId,
      accountId: binding.accountId,
      generation: gen,
      discardResource: 'sync_merge_remap_limit'
    })
    const localItems = await memoryItemRepository.listAllByOwnerId(binding.accountId, {
      includeDeleted: true
    })
    // 检查点：本机枚举完成（真实步；整包 pull 前可见条）
    if (alignTotal != null) {
      await reportAlignSegmentCheckpoint('align_merge', localItems.length, alignTotal)
    }
    // pull 为对齐子步：并入 align_merge 计数，不单独 phase_only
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
    // 检查点：云端 pull 完成（整包请求结束跳变；分子=本机+云侧已见上界内真实量）
    if (alignTotal != null) {
      await reportAlignSegmentCheckpoint(
        'align_merge',
        localItems.length + remoteItems.length,
        alignTotal
      )
    }
    const merged = mergeMemoryItemsByUpdatedAt(localItems, remoteItems, binding.accountId)
    if (merged.length < remoteItems.length || merged.length < localItems.length) {
      flowFail('MemorySync', 'SYNC_MERGE_LOCAL_REMOTE', startedAt, new Error('merge_shrunk'))
      return { ok: false, errorCode: 'SYNC_MERGE_FAILED', error: 'merge_shrunk' }
    }
    if (alignTotal != null) {
      await reportAlignSegmentCheckpoint('align_merge', merged.length, alignTotal)
    }

    const outbound = filterCloudSyncableMemoryItems(merged)
    // 先盖云（ADR-017 允许相对历史 bookmark 缩量），成功后再写本机全集
    const result = await replaceRemoteWithLocalItems(token.accessToken, outbound, {
      allowDestructiveShrink: true
    })
    if (await shouldDiscardStaleMemorySyncWrite('sync_merge_idb', gen)) {
      return { ok: false, errorCode: 'SYNC_MERGE_FAILED', error: 'generation_invalidated' }
    }
    await memoryItemRepository.replaceOwnerItems(binding.accountId, merged)
    // 云端并集写回本机后 bump，可见壳（Side Panel / Vault）重探，避免卡空态
    void bumpMemoryVaultRevision().catch(error => {
      logger.warn('MemorySync', '库修订信号更新失败', error)
    })
    if (await shouldDiscardStaleMemorySyncWrite('sync_merge_prefs', gen)) {
      return { ok: false, errorCode: 'SYNC_MERGE_FAILED', error: 'generation_invalidated' }
    }
    const now = new Date().toISOString()
    await patchSyncPrefs({
      enabled: true,
      lastPushedAt: now,
      lastPulledAt: now
    })
    if (alignTotal != null) {
      await reportAlignSegmentCheckpoint('align_merge', alignTotal, alignTotal)
    }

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
 * 增量云同步入口：入队串行（与 setEnabled 共用队列）。
 * 定时闹钟 / 手动「立即同步」/ 开启对齐后首轮均经此入口。
 */
export function handleIncrementalMemorySync(): Promise<RunIncrementalMemorySyncResponse> {
  return enqueueMemorySyncLifecycle(() => handleIncrementalMemorySyncUnlocked())
}

/**
 * 增量无锁包装：读 binding 前先捕获代际；写 running 前复检代际有效；
 * 落盘 runtime/水位前复查代际与绑定未变。
 */
async function handleIncrementalMemorySyncUnlocked(options?: {
  /** SET_SYNC_ENABLED 本轮已跑过 asset 对齐时跳过，避免同秒重复拉推 */
  skipPreferenceAssetSync?: boolean
  /**
   * 开同步对齐后紧跟增量：保留 progress* 作分母延续，禁止 clearProgress 抹条。
   * 「立即同步」入口默认 false（新开一轮）。
   */
  carryProgress?: boolean
  /**
   * asset 首对齐已失败：增量摘录成功也不写 idle+lastCompletedAt，
   * 由调用方落定 error（避免完成时间覆盖失败态）。
   */
  skipSettleOnSuccess?: boolean
}): Promise<RunIncrementalMemorySyncResponse> {
  const epochAtStart = memorySyncEnableEpoch
  const bindingAtStart = await getAccountBinding()
  if (!bindingAtStart) {
    return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
  }
  const prefsAtStart = await getSyncPrefs()
  if (!prefsAtStart.enabled) {
    // 关同步并发的 alarm：直接失败码，不写 runtime
    return {
      ok: false,
      errorCode: 'SYNC_INCREMENTAL_FAILED',
      error: 'sync_disabled'
    }
  }

  const accountIdAtStart = bindingAtStart.accountId
  // 写 running 前复检：await 间隙换号/关同步不得把旧代际标成 running
  if (!(await isMemorySyncGenerationValid(accountIdAtStart, epochAtStart))) {
    logger.info('MemorySync', '增量启动前代际/绑定已失效，不写 running', {
      accountIdAtStart,
      epochAtStart,
      currentEpoch: memorySyncEnableEpoch
    })
    return {
      ok: false,
      errorCode: 'SYNC_INCREMENTAL_FAILED',
      error: 'generation_invalidated'
    }
  }

  if (options?.carryProgress === true) {
    // 延续对齐 counted：只刷新 running，禁止 clearProgress / 禁止无计数开段
    await patchSyncRuntime(
      {
        state: 'running',
        startedAt: new Date().toISOString()
      },
      { clearLastErrorCode: true }
    )
  } else {
    // 独立增量首帧：running + 清计数；不抢写 pull 阶段名（空工作则全程通用「正在同步…」至 settle；
    // 有活后由 reportCountedSegmentOpen 立刻写 0/total 出条）。
    await patchSyncRuntime(
      {
        state: 'running',
        startedAt: new Date().toISOString()
      },
      { clearLastErrorCode: true, clearProgress: true }
    )
  }

  try {
    const result = await runIncrementalMemorySync({
      accountIdAtStart,
      epochAtStart,
      skipPreferenceAssetSync: options?.skipPreferenceAssetSync === true,
      carryProgress: options?.carryProgress === true
    })
    if (!(await isMemorySyncGenerationValid(accountIdAtStart, epochAtStart))) {
      logger.info('MemorySync', '增量代际/绑定已失效，丢弃 runtime 回写', {
        accountIdAtStart,
        epochAtStart,
        currentEpoch: memorySyncEnableEpoch
      })
      return {
        ok: false,
        errorCode: 'SYNC_INCREMENTAL_FAILED',
        error: 'generation_invalidated'
      }
    }
    if (result.ok) {
      if (options?.skipSettleOnSuccess === true) {
        // 调用方将落定 error：不写 lastCompletedAt
        return result
      }
      // 落定前必经满格，再 idle 收起
      await settleMemorySyncRuntimeSuccessSafe()
    } else {
      // 失败：保留 progress* 停在真实位置；清完成时间防冒充全成功
      await patchMemorySyncRuntimeSafe(
        {
          state: 'error',
          lastErrorCode: result.errorCode
        },
        { clearStartedAt: true, clearLastCompletedAt: true },
        '增量失败写 runtime 失败'
      )
    }
    return result
  } catch (error) {
    if (await isMemorySyncGenerationValid(accountIdAtStart, epochAtStart)) {
      await patchMemorySyncRuntimeSafe(
        {
          state: 'error',
          lastErrorCode: 'SYNC_INCREMENTAL_FAILED'
        },
        { clearStartedAt: true, clearLastCompletedAt: true },
        '增量异常写 runtime 失败'
      )
    }
    throw error
  }
}

async function runIncrementalMemorySync(generation: {
  accountIdAtStart: string
  epochAtStart: number
  skipPreferenceAssetSync?: boolean
  /** 对齐后紧跟：未知分母 / 空段不得 clearProgressCounts 抹掉已有 counted */
  carryProgress?: boolean
}): Promise<RunIncrementalMemorySyncResponse> {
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
    // I2：退避未到期 → 零网络（闹钟 / 兜底 / 手动均尊重）
    if (isPushBackoffActive(syncPrefs.pushBackoff, Date.now())) {
      flowOk('MemorySync', 'INCREMENTAL_SYNC', startedAt, {
        skipped: true,
        reason: 'push_backoff',
        nextRetryAt: syncPrefs.pushBackoff?.nextRetryAt ?? null
      })
      return {
        ok: false,
        errorCode: 'SYNC_INCREMENTAL_FAILED',
        error: 'push_backoff'
      }
    }
    if (binding.accountId !== generation.accountIdAtStart) {
      flowOk('MemorySync', 'INCREMENTAL_SYNC', startedAt, {
        skipped: true,
        reason: 'account_switched'
      })
      return {
        ok: false,
        errorCode: 'SYNC_INCREMENTAL_FAILED',
        error: 'generation_invalidated'
      }
    }

    if (
      await shouldDiscardStaleMemorySyncWrite('sync_incremental_remap', {
        accountIdAtStart: generation.accountIdAtStart,
        epochAtStart: generation.epochAtStart
      })
    ) {
      return {
        ok: false,
        errorCode: 'SYNC_INCREMENTAL_FAILED',
        error: 'generation_invalidated'
      }
    }
    const incrementalRemap = await remapLocalProfileCatchingPreferenceLimit({
      localProfileId: profile.localProfileId,
      accountId: binding.accountId,
      generation: {
        accountIdAtStart: generation.accountIdAtStart,
        epochAtStart: generation.epochAtStart
      },
      discardResource: 'sync_incremental_remap_limit'
    })
    const skipAssetDueToRemapBlock = incrementalRemap.preferenceMergeBlocked

    const since = syncPrefs.lastPulledAt
    // pull 开段 counted：全量用 status.remoteCount（含 0=确认空段）；增量 since 分母不可知 → null 短暂 unknown
    let pullKnownTotal: number | null = null
    if (!since) {
      try {
        const remoteStatusBefore = await fetchRemoteSyncStatus(token.accessToken)
        // 0 亦为已知：走空段开段（不挂阶段名）；>0 立刻 0/total 出条
        pullKnownTotal = Math.max(0, Math.floor(remoteStatusBefore.remoteCount))
      } catch (statusError) {
        logger.warn(
          'MemorySync',
          '增量 pull 前 status 失败（继续 pull，分母未知短暂窗）',
          statusError
        )
      }
    }
    // carryProgress + 分母未知：保留对齐 counted，禁止 clear 抹条（未知段才走 phase_only）
    if (pullKnownTotal != null) {
      await reportCountedSegmentOpen('pull', pullKnownTotal)
    } else if (generation.carryProgress !== true) {
      await reportCountedSegmentOpen('pull', null)
    }

    // I3：pull 瞬时失败可放行 push；确定性 401/403 整轮停
    let remoteRaw: MemoryItem[] = []
    let pullTransientError: unknown = null
    try {
      remoteRaw = await pullRemoteMemoryItems(token.accessToken, {
        ...(since ? { since } : {})
      })
    } catch (pullError) {
      if (isPullDeterministicStopFailure(pullError)) {
        throw pullError
      }
      if (isPullTransientFailure(pullError)) {
        pullTransientError = pullError
        logger.warn('MemorySync', '增量 pull 瞬时失败，继续独立 push', pullError)
        remoteRaw = []
      } else {
        // 拿不准的类：整轮停，不自行放行 push
        throw pullError
      }
    }

    const remoteParsed = pullTransientError ? [] : parseCloudItems(remoteRaw)

    // 全量 pull：status 有数但 Zod 解析为空 → 中止（防再演 454→5）；类型策略过滤不算解析失败
    if (
      !pullTransientError &&
      !since &&
      pullKnownTotal != null &&
      pullKnownTotal > 0 &&
      remoteParsed.length === 0
    ) {
      flowFail('MemorySync', 'INCREMENTAL_SYNC', startedAt, new Error('pull_empty_mismatch'))
      return {
        ok: false,
        errorCode: 'SYNC_INCREMENTAL_FAILED',
        error: 'pull_empty_mismatch'
      }
    }
    if (!pullTransientError && !since && pullKnownTotal == null) {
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
    if (!pullTransientError && remoteRaw.length > 0 && remoteParsed.length < remoteRaw.length) {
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

    const merged = pullTransientError
      ? localBefore
      : mergeMemoryItemsByUpdatedAt(localBefore, remoteItems, binding.accountId)
    // 增量：只写回相对本机有变化的条目（含软删）
    const localById = new Map(localBefore.map(item => [item.id, item]))
    const changedLocally = pullTransientError
      ? []
      : merged.filter(item => {
          const prev = localById.get(item.id)
          return !prev || prev.updatedAt !== item.updatedAt || prev.deletedAt !== item.deletedAt
        })
    // IDB / 水位写回前复查代际/绑定：换号或退出后旧结果不得落盘
    if (
      !(await isMemorySyncGenerationValid(generation.accountIdAtStart, generation.epochAtStart))
    ) {
      logger.info('MemorySync', '增量写回前代际失效，丢弃', {
        resource: 'incremental_sync_idb_and_prefs',
        accountIdAtStart: generation.accountIdAtStart,
        epochAtStart: generation.epochAtStart
      })
      return {
        ok: false,
        errorCode: 'SYNC_INCREMENTAL_FAILED',
        error: 'generation_invalidated'
      }
    }

    if (changedLocally.length > 0) {
      await memoryItemRepository.putMany(changedLocally)
      // 增量 pull 写回本机后 bump，可见壳重探
      void bumpMemoryVaultRevision().catch(error => {
        logger.warn('MemorySync', '库修订信号更新失败', error)
      })
      // 云端条目无向量；写回后无感维护补缺（异模型/缺版本亦纳入扫描）
      scheduleEmbeddingMaintenanceAfterCloudPull(changedLocally.length)
    }

    // pull 写回检查点：本阶段原始计数（禁止合成 1/1）
    if (!pullTransientError) {
      if (pullKnownTotal != null && pullKnownTotal > 0) {
        await reportCountedSegmentCheckpoint('pull', remoteItems.length, pullKnownTotal)
      } else if (remoteItems.length > 0) {
        // 事先未知：完成后用真实条数记满本段
        await reportCountedSegmentCheckpoint('pull', remoteItems.length, remoteItems.length)
      }
    }

    // 编辑后自动解除死信；选批排除仍挡住的死信（水位可推进且不堵队）
    const reconciledDeadLetters = reconcilePushDeadLetters(
      syncPrefs.pushDeadLetters,
      merged.map(item => ({ id: item.id, updatedAt: item.updatedAt }))
    )
    const toPush = selectMemoryItemsToPush(merged, syncPrefs.lastPushedAt, {
      ...(reconciledDeadLetters ? { pushDeadLetters: reconciledDeadLetters } : {})
    })
    // push：有工作开段 0/total；空段在 carry 时保留上段 counted，禁止 clear 抹条
    if (toPush.length > 0) {
      await reportCountedSegmentOpen('push', toPush.length)
    } else if (generation.carryProgress !== true) {
      await reportCountedSegmentOpen('push', 0)
    }

    let pushResult: ResilientPushResult = {
      written: 0,
      pushedItems: [],
      isolated: []
    }
    let pushTransientCause: unknown = null
    try {
      pushResult = await pushRemoteMemoryItemsResilient(token.accessToken, toPush, {
        onBatchProgress: async progress => {
          await reportCountedSegmentCheckpoint('push', progress.processed, progress.total)
        }
      })
    } catch (pushError) {
      if (pushError instanceof MemorySyncPushPartialTransientError) {
        pushResult = pushError.partial
        pushTransientCause = pushError.causeError
      } else if (isPushAuthLinkageFailure(pushError)) {
        throw pushError
      } else if (isTransientPushFailure(pushError)) {
        pushTransientCause = pushError
      } else {
        throw pushError
      }
    }
    if (toPush.length > 0) {
      await reportCountedSegmentCheckpoint(
        'push',
        pushResult.written,
        Math.max(toPush.length, pushResult.written)
      )
    }

    const now = new Date().toISOString()
    // pull 失败：水位保持原样（缺失则仍缺失，禁止墙钟兜底）
    const nextPulledAt = pullTransientError
      ? syncPrefs.lastPulledAt
      : remoteItems.length > 0
        ? remoteItems.reduce(
            (max, item) => (item.updatedAt > max ? item.updatedAt : max),
            remoteItems[0]!.updatedAt
          )
        : (since ?? syncPrefs.lastPulledAt)
    // 只按 toPush 升序连续成功前缀推进；零成功且无旧水位 → undefined
    const nextPushedAt = computeNextPushedAtFromContinuousPrefix({
      toPushOrdered: toPush,
      pushedItems: pushResult.pushedItems,
      isolatedIds: new Set(pushResult.isolated.map(item => item.id)),
      previous: syncPrefs.lastPushedAt,
      nowIso: now
    })

    // push 网络后再检一次，避免 await 间隙换号仍推进水位
    if (
      !(await isMemorySyncGenerationValid(generation.accountIdAtStart, generation.epochAtStart))
    ) {
      logger.info('MemorySync', '增量水位回写前代际失效，丢弃', {
        resource: 'incremental_sync_prefs',
        accountIdAtStart: generation.accountIdAtStart,
        epochAtStart: generation.epochAtStart
      })
      return {
        ok: false,
        errorCode: 'SYNC_INCREMENTAL_FAILED',
        error: 'generation_invalidated'
      }
    }

    const nextDeadLetters = applyIsolatedToDeadLetters(
      reconciledDeadLetters,
      pushResult.isolated,
      now
    )

    if (pushTransientCause) {
      // 先落已成功水位 + 死信，再持久化退避（SW 重启仍尊重）
      const backoff = buildNextPushBackoff({
        previous: syncPrefs.pushBackoff,
        nowMs: Date.now(),
        lastErrorCode:
          pushTransientCause instanceof Error ? pushTransientCause.message : 'push_transient'
      })
      const afterPartial: SyncPrefs = {
        ...syncPrefs,
        pushBackoff: backoff
      }
      if (nextPulledAt) {
        afterPartial.lastPulledAt = nextPulledAt
      } else {
        delete afterPartial.lastPulledAt
      }
      if (nextPushedAt) {
        afterPartial.lastPushedAt = nextPushedAt
      } else {
        delete afterPartial.lastPushedAt
      }
      if (nextDeadLetters && Object.keys(nextDeadLetters).length > 0) {
        afterPartial.pushDeadLetters = nextDeadLetters
      } else {
        delete afterPartial.pushDeadLetters
      }
      await setSyncPrefs(SyncPrefsSchema.parse(afterPartial))
      flowFail('MemorySync', 'INCREMENTAL_SYNC', startedAt, pushTransientCause)
      if (pushTransientCause instanceof FetchFailureError && pushTransientCause.status === 401) {
        await maybeEnqueueFormalSession401Remap(pushTransientCause)
      } else if (
        pushTransientCause instanceof FetchFailureError &&
        pushTransientCause.status === 403 &&
        pushTransientCause.message === 'pro_required'
      ) {
        await enforceSyncRequiresPro()
      }
      return {
        ok: false,
        errorCode: 'SYNC_INCREMENTAL_FAILED',
        error:
          pushTransientCause instanceof Error ? pushTransientCause.message : 'push_transient_failed'
      }
    }

    await persistSyncPrefsAfterPush({
      base: syncPrefs,
      lastPulledAt: nextPulledAt,
      lastPushedAt: nextPushedAt,
      pushDeadLetters: nextDeadLetters,
      clearBackoff: true
    })

    // 摘录增量成功后串行跑偏好 asset；本轮单次、失败不回滚摘录水位，但须以部分失败落定（禁止冒充全成功）
    let assetOk = true
    let assetSkipped = false
    let assetErrorCode: string | null = null
    if (generation.skipPreferenceAssetSync === true || skipAssetDueToRemapBlock) {
      assetSkipped = true
      logger.info(
        'MemorySync',
        skipAssetDueToRemapBlock
          ? 'remap 偏好超限，跳过增量 asset'
          : '本轮已做过 asset 对齐，跳过增量 asset'
      )
    } else if (
      token.userId === binding.accountId &&
      (await isMemorySyncGenerationValid(generation.accountIdAtStart, generation.epochAtStart))
    ) {
      const assetResult = await runIncrementalPreferenceAssetSync({
        accessToken: token.accessToken,
        ownerId: binding.accountId,
        isGenerationValid: () =>
          isMemorySyncGenerationValid(generation.accountIdAtStart, generation.epochAtStart)
      })
      assetOk = assetResult.ok
      assetSkipped = assetResult.ok ? (assetResult.skipped ?? false) : false
      if (!assetResult.ok) {
        assetErrorCode = assetResult.errorCode
        logger.warn('MemorySync', '增量 asset 未完成（摘录增量已成功）', {
          errorCode: assetResult.errorCode,
          error: assetResult.error ?? null
        })
      }
    } else if (token.userId !== binding.accountId) {
      assetSkipped = true
      logger.info('MemorySync', '增量 asset 段 token/账号不一致，跳过', {
        tokenUserId: token.userId,
        bindingAccountId: binding.accountId
      })
    }

    flowOk('MemorySync', 'INCREMENTAL_SYNC', startedAt, {
      pulled: remoteItems.length,
      changedLocally: changedLocally.length,
      pushed: pushResult.written,
      isolated: pushResult.isolated.length,
      // 增量工作集（水位邻域 + 远程点查补齐后的 LWW 并集），非全库
      incrementalWorkingSetSize: merged.length,
      since: since ?? null,
      lastPulledAt: nextPulledAt,
      lastPushedAt: nextPushedAt,
      pullTransient: Boolean(pullTransientError),
      assetOk,
      assetSkipped,
      assetErrorCode
    })

    if (pullTransientError) {
      return {
        ok: false,
        errorCode: resolveSyncPullFailureCode(pullTransientError, 'SYNC_INCREMENTAL_FAILED'),
        error:
          pullTransientError instanceof Error
            ? `pull_transient:${pullTransientError.message}`
            : 'pull_transient'
      }
    }

    // 摘录水位已推进；asset 失败 → 整轮标失败供 UI 显示「同步失败，点击图标重试」
    if (!assetOk) {
      return {
        ok: false,
        errorCode: 'SYNC_INCREMENTAL_FAILED',
        error: assetErrorCode ?? 'asset_sync_failed'
      }
    }

    return {
      ok: true,
      pulled: remoteItems.length,
      pushed: pushResult.written,
      mergedLocal: merged.length,
      ...(nextPulledAt ? { lastPulledAt: nextPulledAt } : {}),
      ...(nextPushedAt ? { lastPushedAt: nextPushedAt } : {})
    }
  } catch (error) {
    flowFail('MemorySync', 'INCREMENTAL_SYNC', startedAt, error)
    // I2：确定性 401 → 与 GET_SYNC_STATUS 同口径 formal remap；403 pro_required → 关同步。
    // remap 入 account-session 队列（非 memorySyncLifecycleTail），flush 直推云、无自死锁。
    // 离线 / 5xx / 其它 403（如 owner_mismatch）不误清会话、不关同步。
    const linkageError =
      error instanceof MemorySyncPushPartialTransientError ? error.causeError : error
    if (linkageError instanceof FetchFailureError && linkageError.status === 401) {
      await maybeEnqueueFormalSession401Remap(linkageError)
    } else if (
      linkageError instanceof FetchFailureError &&
      linkageError.status === 403 &&
      linkageError.message === 'pro_required'
    ) {
      await enforceSyncRequiresPro()
    } else if (isTransientPushFailure(error) || isTransientPushFailure(linkageError)) {
      // 整批瞬时失败（无 partial）：持久化退避
      try {
        const prefs = await getSyncPrefs()
        const backoff = buildNextPushBackoff({
          previous: prefs.pushBackoff,
          nowMs: Date.now(),
          lastErrorCode: linkageError instanceof Error ? linkageError.message : 'push_transient'
        })
        await patchSyncPrefs({ pushBackoff: backoff })
      } catch (backoffError) {
        logger.warn('MemorySync', '写 push 退避失败', backoffError)
      }
    }
    const catchErrorMessage =
      (linkageError instanceof Error ? linkageError.message : null) ??
      (error instanceof Error ? error.message : null)
    return {
      ok: false,
      errorCode: resolveSyncPullFailureCode(
        linkageError instanceof Error ? linkageError : error,
        'SYNC_INCREMENTAL_FAILED'
      ),
      ...(catchErrorMessage ? { error: catchErrorMessage } : {})
    }
  }
}

/** 本机盖云对齐（仅 SET_SYNC_ENABLED 内部；策略 A：本机空库且云端有数时拒绝，防误清空云） */
export async function handleSyncReplaceWithLocal(
  generation?: MemorySyncGeneration,
  progress?: { alignProgressTotal: number }
): Promise<SyncReplaceWithLocalResponse> {
  const startedAt = flowStart('MemorySync', 'SYNC_REPLACE_WITH_LOCAL')
  const alignTotal = progress?.alignProgressTotal
  try {
    const [binding, profile, token] = await Promise.all([
      getAccountBinding(),
      getOrCreateLocalProfile(),
      requireAccessToken()
    ])
    if (!binding || !token) {
      return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
    }
    const gen: MemorySyncGeneration = generation ?? {
      accountIdAtStart: binding.accountId,
      epochAtStart: memorySyncEnableEpoch
    }
    if (binding.accountId !== gen.accountIdAtStart) {
      return { ok: false, errorCode: 'SYNC_REPLACE_LOCAL_FAILED', error: 'generation_invalidated' }
    }

    if (await shouldDiscardStaleMemorySyncWrite('sync_replace_local_remap', gen)) {
      return { ok: false, errorCode: 'SYNC_REPLACE_LOCAL_FAILED', error: 'generation_invalidated' }
    }
    // 偏好超限只记阻断态；replace 本路径不跑 asset，摘录盖云照常
    await remapLocalProfileCatchingPreferenceLimit({
      localProfileId: profile.localProfileId,
      accountId: binding.accountId,
      generation: gen,
      discardResource: 'sync_replace_local_remap_limit'
    })
    const items = await memoryItemRepository.listAllByOwnerId(binding.accountId, {
      includeDeleted: true
    })
    // 检查点：本机枚举完成（整包 replace 前可见条）
    if (alignTotal != null) {
      await reportAlignSegmentCheckpoint('align_local', items.length, alignTotal)
    }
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
      if (await shouldDiscardStaleMemorySyncWrite('sync_replace_local_empty_prefs', gen)) {
        return {
          ok: false,
          errorCode: 'SYNC_REPLACE_LOCAL_FAILED',
          error: 'generation_invalidated'
        }
      }
      await patchSyncPrefs({ enabled: true })
      if (alignTotal != null) {
        await reportAlignSegmentCheckpoint('align_local', alignTotal, alignTotal)
      }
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
    if (await shouldDiscardStaleMemorySyncWrite('sync_replace_local_prefs', gen)) {
      return { ok: false, errorCode: 'SYNC_REPLACE_LOCAL_FAILED', error: 'generation_invalidated' }
    }
    await patchSyncPrefs({
      enabled: true,
      lastPushedAt: new Date().toISOString()
    })
    if (alignTotal != null) {
      await reportAlignSegmentCheckpoint('align_local', alignTotal, alignTotal)
    }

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
export async function handleSyncReplaceWithRemote(
  generation?: MemorySyncGeneration,
  progress?: { alignProgressTotal: number }
): Promise<SyncReplaceWithRemoteResponse> {
  const startedAt = flowStart('MemorySync', 'SYNC_REPLACE_WITH_REMOTE')
  const alignTotal = progress?.alignProgressTotal
  try {
    const [binding, profile, token] = await Promise.all([
      getAccountBinding(),
      getOrCreateLocalProfile(),
      requireAccessToken()
    ])
    if (!binding || !token) {
      return { ok: false, errorCode: 'SYNC_NOT_AUTHENTICATED' }
    }
    const gen: MemorySyncGeneration = generation ?? {
      accountIdAtStart: binding.accountId,
      epochAtStart: memorySyncEnableEpoch
    }
    if (binding.accountId !== gen.accountIdAtStart) {
      return { ok: false, errorCode: 'SYNC_REPLACE_REMOTE_FAILED', error: 'generation_invalidated' }
    }

    if (await shouldDiscardStaleMemorySyncWrite('sync_replace_remote_remap', gen)) {
      return { ok: false, errorCode: 'SYNC_REPLACE_REMOTE_FAILED', error: 'generation_invalidated' }
    }
    // 偏好超限只记阻断态；replace 本路径不跑 asset，云盖本机照常
    const localRemap = await remapLocalProfileCatchingPreferenceLimit({
      localProfileId: profile.localProfileId,
      accountId: binding.accountId,
      generation: gen,
      discardResource: 'sync_replace_remote_remap_limit'
    })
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
    // 检查点 1：pull 完成（并入 align_remote，不另开 pull phase）
    if (alignTotal != null) {
      await reportAlignSegmentCheckpoint('align_remote', remoteItems.length, alignTotal)
    }
    const merged = mergeMemoryItemsByUpdatedAt(localItems, remoteItems, binding.accountId)

    // 有 pending 摘录时不得静默清空 localProfile 桶；偏好超限未 remap 完亦不得 purge 源桶
    if (
      !localRemap.preferenceMergeBlocked &&
      profile.localProfileId !== binding.accountId &&
      (localRemap.remapped || localRemap.activeExcerptCount === 0)
    ) {
      if (await shouldDiscardStaleMemorySyncWrite('sync_replace_remote_purge', gen)) {
        return {
          ok: false,
          errorCode: 'SYNC_REPLACE_REMOTE_FAILED',
          error: 'generation_invalidated'
        }
      }
      // 本地档已 remap 或无 pending 摘录：整桶销毁残留派生（非同步合并面）
      await purgeOwnerLocalData(profile.localProfileId, {
        clearGlobalPrivacyCaches: false
      })
    }
    if (await shouldDiscardStaleMemorySyncWrite('sync_replace_remote_idb', gen)) {
      return { ok: false, errorCode: 'SYNC_REPLACE_REMOTE_FAILED', error: 'generation_invalidated' }
    }
    // 条目替换；裁剪图 / 页预览 / 画像事实保留，仅联动清被移除条目派生
    const written = await memoryItemRepository.replaceOwnerItems(binding.accountId, merged)
    // 云盖本机写回后 bump（含云端真 0 条），可见壳重探并收起同步中空态
    void bumpMemoryVaultRevision().catch(error => {
      logger.warn('MemorySync', '库修订信号更新失败', error)
    })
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
    if (await shouldDiscardStaleMemorySyncWrite('sync_replace_remote_prefs', gen)) {
      return { ok: false, errorCode: 'SYNC_REPLACE_REMOTE_FAILED', error: 'generation_invalidated' }
    }
    await patchSyncPrefs({
      enabled: true,
      lastPulledAt,
      ...(lastPushedAt ? { lastPushedAt } : {})
    })
    // 检查点 2：写回完成 → align band 满
    if (alignTotal != null) {
      await reportAlignSegmentCheckpoint('align_remote', alignTotal, alignTotal)
    }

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
