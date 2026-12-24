/**
 * Side Panel 身份/账号域：称呼、鉴权拓扑、Turnstile、退登回迁、云准备态。
 * 从 use-sidepanel-page 机械抽出；经 DI 接 cold-start signedIn 等，零行为。
 */
import { computed, ref, type ComputedRef, type Ref } from 'vue'
import {
  msUntilCaptchaRetry,
  resolveCloudPrepFailedCopyKey,
  resolveCloudPreparationStatus
} from '@/core/identity/turnstile-cloud-prep'
import type { TurnstileCaptchaFailureReason } from '@/core/identity/turnstile-captcha-state'
import { getDeviceSession } from '@/infrastructure/identity/device-session-service'
import { getAccountBinding } from '@/infrastructure/identity/local-profile-service'
import {
  authSignIn,
  ensureTrialTokenBackground,
  fetchAuthState
} from '@/infrastructure/messaging/background-client'
import { fetchPreferredNameWithGenerationRetry } from '@/infrastructure/messaging/preferred-name-generation-retry'
import { normalizePreferredName } from '@/core/identity/preferred-name'
import {
  clearSignOutRemapNotice,
  readSignOutRemapNotice,
  type SignOutRemapNotice
} from '@/infrastructure/storage/sign-out-remap-notice-storage'
import {
  downloadLocalMemoryBackup,
  localMemoryBackupFilename
} from '@/infrastructure/browser/download-local-memory-envelope'
import { t } from '@/infrastructure/i18n/t'
import type { ConversationTurn } from '@/pages/sidepanel/recall-conversation-types'
import type { RecallShellVaultState } from '@/core/recall/recall-shell-empty-copy'

/**
 * 本机称呼信封 → 首帧定态（拓扑可定；零网络）；
 * 与远端不一致时由 loadPreferredName 明确更正，禁止空串冒充「未设置」。
 * assembler 可在 cold-start 前调用，缩短问候空窗。
 */
export async function hydratePreferredNameInto(preferredName: Ref<string>): Promise<void> {
  try {
    // 动态 import：纯只读 page-snapshot；禁止 account-context-service（迁移写）；避首帧 Zod
    const { readPageSnapshotEnvelope, resolvePageScopeKeyFromLocal } =
      await import('@/infrastructure/data-service/page-snapshot-reader')
    const scopeKey = await resolvePageScopeKeyFromLocal()
    const preferredRead = await readPageSnapshotEnvelope<{ preferredName: string }>({
      resourceKey: 'account.preferred_name',
      scopeKey
    })
    if (preferredRead.status !== 'unknown') {
      preferredName.value = normalizePreferredName(preferredRead.envelope.data.preferredName)
      return
    }
    const contextRead = await readPageSnapshotEnvelope<{ preferredName: string | null }>({
      resourceKey: 'account.context',
      scopeKey
    })
    if (
      contextRead.status !== 'unknown' &&
      contextRead.envelope.data.preferredName !== null &&
      contextRead.envelope.data.preferredName !== undefined
    ) {
      preferredName.value = normalizePreferredName(contextRead.envelope.data.preferredName)
    }
  } catch {
    // 忽略：快照失败不挡主路径；后续 loadPreferredName 更正
  }
}

export type UseSidepanelIdentityOptions = {
  /**
   * 本地称呼；assembler 先建 ref 供 cold-start，再注入本域。
   * 空则问候仅时段，禁止用账号名/用户名兜底。
   */
  preferredName: Ref<string>
  signedIn: Ref<boolean | null>
  conversationTurns: Ref<ConversationTurn[]>
  showColdStartGate: ComputedRef<boolean> | Ref<boolean>
  vaultState: Ref<RecallShellVaultState>
  showToastError: (message: string) => void
  refreshLoginMigrationGate: () => void | Promise<void>
  /** Panel 已卸载：代际重试 / 迟到响应不得写 ref。由 assembler 在 unmount 置 true。 */
  isSidePanelUnmounted: () => boolean
  /**
   * 是否在构造时立即 hydrate 本机称呼快照。
   * assembler 若已提前调用可传 false，避免双读。
   */
  hydratePreferredNameOnInit?: boolean
}

/** Side Panel 身份：本机快照 + GET_AUTH_STATE + captcha 冷却 + 退登导出。 */
export function useSidepanelIdentity(options: UseSidepanelIdentityOptions) {
  const {
    preferredName,
    signedIn,
    conversationTurns,
    showColdStartGate,
    vaultState,
    showToastError,
    refreshLoginMigrationGate,
    isSidePanelUnmounted,
    hydratePreferredNameOnInit = true
  } = options

  /** Turnstile 失败 → 次级状态行（仅 failed，不含 pending） */
  const turnstileCaptchaRetryNeeded = ref(false)
  /** 最近一次失败原因；旧状态无 reason 按 unreachable 呈现 */
  const turnstileCaptchaFailureReason = ref<TurnstileCaptchaFailureReason | null>(null)
  /** 冷却到期时刻 ISO；用于自愈定时器 */
  const turnstileCaptchaRetryAt = ref<string | null>(null)
  /** 未登录且尚无匿名会话（懒创建 pending） */
  const trialTokenPending = ref(false)
  /** 本挂载周期至多补触发一次后台匿名会话 */
  const ensureTrialBackgroundOnce = ref(false)
  /** 冷却到期补触发定时器；新状态 / 卸载时清理 */
  let captchaRetryTimer: ReturnType<typeof setTimeout> | null = null
  /** invalid 退登后：全量回迁提示（flush 成败分文案） */
  const signOutRemapNotice = ref<SignOutRemapNotice | null>(null)
  const signOutRemapExportBusy = ref(false)
  /** 扩展绑定账号 id（对照官网 UI 桥） */
  const extensionAccountId = ref<string | null>(null)
  /** 扩展当前是否匿名占位（异账号提示豁免） */
  const extensionSignedInFormal = ref(false)

  async function hydratePreferredNameFromLocalSnapshot(): Promise<void> {
    await hydratePreferredNameInto(preferredName)
  }
  // 挂载前尽早读本机快照，缩短问候首帧空窗（几何已锁单行，仍减少文案闪烁）
  if (hydratePreferredNameOnInit) {
    void hydratePreferredNameFromLocalSnapshot()
  }

  /** 准备阶段云端验证状态行 */
  const cloudPreparationStatus = computed(() =>
    resolveCloudPreparationStatus({
      signedIn: signedIn.value,
      trialTokenPending: trialTokenPending.value,
      turnstileCaptchaRetryNeeded: turnstileCaptchaRetryNeeded.value
    })
  )
  /** 失败态次级文案 key（timeout / unreachable） */
  const cloudPrepFailedCopyKey = computed(() =>
    resolveCloudPrepFailedCopyKey(turnstileCaptchaFailureReason.value)
  )
  /** 门禁未挡 + 库未就绪时在首存空态仅展示 failed 次级文案 */
  const showCloudFailureInEmpty = computed(() => {
    if (showColdStartGate.value || vaultState.value === 'ready') {
      return false
    }
    return cloudPreparationStatus.value === 'failed'
  })

  /** 清理冷却到期补触发定时器。 */
  function clearCaptchaRetryTimer(): void {
    if (captchaRetryTimer !== null) {
      clearTimeout(captchaRetryTimer)
      captchaRetryTimer = null
    }
  }

  /**
   * failed 且 retryAt 在未来时设定时器；到期发一次 ensure。
   * 已到期（ms=0）立即触发；无效 ISO 跳过。
   */
  function scheduleCaptchaRetryIfNeeded(): void {
    clearCaptchaRetryTimer()
    if (cloudPreparationStatus.value !== 'failed') {
      return
    }
    const retryAt = turnstileCaptchaRetryAt.value
    if (!retryAt) {
      return
    }
    const ms = msUntilCaptchaRetry(retryAt, Date.now())
    if (ms === null) {
      return
    }
    captchaRetryTimer = setTimeout(() => {
      captchaRetryTimer = null
      void ensureTrialTokenBackground().catch(() => {
        // 忽略：后台触发失败不挡主路径
      })
    }, ms)
  }

  /** 读取账号称呼供空态问候；未登录不盲发；代际失效有界重试 1 次。 */
  async function loadPreferredName(): Promise<void> {
    // 已确认退登：清空且不盲发
    if (signedIn.value === false) {
      preferredName.value = ''
      return
    }
    // 鉴权未 settle：保留本机快照，不盲发 GET_PREFERRED_NAME
    if (signedIn.value !== true || isSidePanelUnmounted()) {
      return
    }
    try {
      const response = await fetchPreferredNameWithGenerationRetry({
        isStillEligible: () => signedIn.value === true && !isSidePanelUnmounted()
      })
      if (!response.ok) {
        // invalidated 耗尽或其它失败：保留本机快照，不装空成功
        return
      }
      preferredName.value = response.preferredName?.trim() ?? ''
    } catch {
      // 失败不覆盖已有展示
    }
  }

  /**
   * 本机 device + binding 先定登录拓扑（与 GET_AUTH_STATE 同口径：两者皆有才算已登录）。
   * handoff 后 epoch bump 窗口内 GET 可能瞬时失败；不得把已落盘会话抹成未登录。
   */
  async function hydrateGreetingIdentityFromLocal(): Promise<void> {
    try {
      const [device, binding] = await Promise.all([getDeviceSession(), getAccountBinding()])
      if (device && binding) {
        signedIn.value = true
        extensionAccountId.value = binding.accountId.trim() || null
        extensionSignedInFormal.value = true
        return
      }
      signedIn.value = false
      extensionAccountId.value = null
      extensionSignedInFormal.value = false
    } catch {
      // 读失败不猜；留给 GET_AUTH_STATE 或保留现值
    }
  }

  /** 读取鉴权态（登录 / 匿名 / captcha）；与称呼解耦。失败不阻塞主路径。 */
  async function loadGreetingIdentity(): Promise<void> {
    await hydrateGreetingIdentityFromLocal()
    try {
      const response = await fetchAuthState()
      if (!response.ok) {
        // 保留本机快照定态；代际/瞬时读失败不得抹成未登录
        turnstileCaptchaRetryNeeded.value = false
        turnstileCaptchaFailureReason.value = null
        turnstileCaptchaRetryAt.value = null
        trialTokenPending.value = false
        clearCaptchaRetryTimer()
        void refreshSignOutRemapNotice()
        return
      }
      signedIn.value = response.signedIn
      extensionAccountId.value = response.binding?.accountId?.trim() || null
      extensionSignedInFormal.value = response.signedIn === true
      turnstileCaptchaRetryNeeded.value = response.turnstileCaptchaRetryNeeded === true
      turnstileCaptchaFailureReason.value =
        response.turnstileCaptchaFailureReason === 'timeout' ||
        response.turnstileCaptchaFailureReason === 'unreachable'
          ? response.turnstileCaptchaFailureReason
          : null
      turnstileCaptchaRetryAt.value = response.turnstileCaptchaRetryAt?.trim() || null
      trialTokenPending.value = response.trialTokenPending === true
      scheduleCaptchaRetryIfNeeded()
      void refreshSignOutRemapNotice()
      if (response.signedIn) {
        void refreshLoginMigrationGate()
        try {
          await clearSignOutRemapNotice()
          signOutRemapNotice.value = null
        } catch {
          // 忽略
        }
      }
    } catch {
      // 保留本机快照；不因抛错把已登录抹 null
      turnstileCaptchaRetryNeeded.value = false
      turnstileCaptchaFailureReason.value = null
      turnstileCaptchaRetryAt.value = null
      trialTokenPending.value = false
      clearCaptchaRetryTimer()
    }
  }

  /** 试用额度用尽：打开官网登录，并清掉会话里残留的登录提示。 */
  async function handleRequestSignInFromRecall(): Promise<void> {
    conversationTurns.value = conversationTurns.value.map(turn => {
      if (turn.role !== 'assistant' || turn.showTrialSignInPrompt !== true) {
        return turn
      }
      const { showTrialSignInPrompt: _cleared, ...rest } = turn
      return rest
    })
    try {
      await authSignIn()
    } catch {
      // 打开登录页失败不挡主路径
    }
    await loadGreetingIdentity()
  }

  async function refreshSignOutRemapNotice(): Promise<void> {
    try {
      signOutRemapNotice.value = await readSignOutRemapNotice()
    } catch {
      signOutRemapNotice.value = null
    }
  }

  async function dismissSignOutRemapNotice(): Promise<void> {
    signOutRemapNotice.value = null
    try {
      await clearSignOutRemapNotice()
    } catch {
      // 忽略
    }
  }

  async function exportAfterSignOutRemap(): Promise<void> {
    if (signOutRemapExportBusy.value) {
      return
    }
    signOutRemapExportBusy.value = true
    try {
      // 动态 import：避免 application/IDB 进入 Side Panel 首帧闭包
      const { assembleCurrentOwnerLocalMemoryBackup } =
        await import('@/application/capture/assemble-local-memory-export')
      const payload = await assembleCurrentOwnerLocalMemoryBackup()
      downloadLocalMemoryBackup({
        filename: localMemoryBackupFilename('yiveno-memory-export'),
        ownerId: payload.ownerId,
        items: payload.items,
        memoryNotes: payload.memoryNotes,
        memoryNotesMeta: payload.memoryNotesMeta,
        preferences: payload.preferences,
        portraitFacts: payload.portraitFacts,
        portraitTombstones: payload.portraitTombstones
      })
    } catch {
      showToastError(t('sidepanel_sign_out_remap_export_failed'))
    } finally {
      signOutRemapExportBusy.value = false
    }
  }

  return {
    turnstileCaptchaRetryNeeded,
    turnstileCaptchaFailureReason,
    turnstileCaptchaRetryAt,
    trialTokenPending,
    ensureTrialBackgroundOnce,
    signOutRemapNotice,
    signOutRemapExportBusy,
    preferredName,
    hydratePreferredNameFromLocalSnapshot,
    extensionAccountId,
    extensionSignedInFormal,
    cloudPreparationStatus,
    cloudPrepFailedCopyKey,
    showCloudFailureInEmpty,
    clearCaptchaRetryTimer,
    scheduleCaptchaRetryIfNeeded,
    loadPreferredName,
    hydrateGreetingIdentityFromLocal,
    loadGreetingIdentity,
    handleRequestSignInFromRecall,
    refreshSignOutRemapNotice,
    dismissSignOutRemapNotice,
    exportAfterSignOutRemap
  }
}
