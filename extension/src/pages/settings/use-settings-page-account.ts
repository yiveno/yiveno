/** 设置页域：设备 / 称呼 / 订阅 / 套餐门户（纯重构，零行为变化）。 */
import { computed, nextTick, type ComputedRef, type Ref } from 'vue'
import type { AccountDeviceListItem } from '@/core/messaging/account-sync-messages'
import {
  isSubscriptionSnapshotFresh,
  type SubscriptionSnapshot
} from '@/core/identity/subscription-snapshot'
import { normalizePreferredName, PREFERRED_NAME_MAX_LENGTH } from '@/core/identity/preferred-name'
import { fetchPreferredNameWithGenerationRetry } from '@/infrastructure/messaging/preferred-name-generation-retry'
import {
  createBillingPortalSession,
  fetchSubscriptionStatus,
  listAccountDevices,
  renameAccountDevice,
  revokeAccountDevice,
  updatePreferredName
} from '@/infrastructure/messaging/background-client'
import { sectionNeedsAccountDevices } from '@/pages/settings/settings-section-load-gate'
import {
  formatAccountDevicesError,
  tAccountSyncError
} from '@/infrastructure/i18n/background-error'
import { t } from '@/infrastructure/i18n/t'
import { triggerMicroConfirm } from '@/ui/use-micro-confirm'
import type { SettingsSectionId } from '@/core/settings/settings-sections'
import type { AwaitingWebsiteReturnKind } from '@/pages/settings/settings-visibility-refresh'

type SettingsLoadState = 'loading' | 'ready' | 'error'

export type UseSettingsPageAccountDeps = {
  activeSection: Ref<SettingsSectionId>
  signedIn: Ref<boolean>
  accountDevices: Ref<AccountDeviceListItem[]>
  accountDevicesState: Ref<SettingsLoadState>
  accountDevicesError: Ref<string>
  accountDevicesBusyId: Ref<string | null>
  accountDeviceRenameId: Ref<string | null>
  accountDeviceRenameDraft: Ref<string>
  accountDeviceRenameError: Ref<string>
  pendingRevokeDevice: Ref<AccountDeviceListItem | null>
  revokeDeviceDialogOpen: Ref<boolean>
  /** 吊销确认弹窗专用错误；勿与列表 accountDevicesError 混用。 */
  revokeDeviceError: Ref<string>
  preferredName: Ref<string>
  preferredNameDraft: Ref<string>
  preferredNameError: Ref<string>
  preferredNameEditing: Ref<boolean>
  savingPreferredName: Ref<boolean>
  preferredNameInputRef: Ref<{
    focus: () => void
    inputEl?: HTMLInputElement | null
  } | null>
  managePlanBusy: Ref<boolean>
  managePlanError: Ref<string>
  subscriptionState: Ref<SettingsLoadState>
  subscriptionSnapshot: Ref<SubscriptionSnapshot | null>
  subscriptionIsPro: Ref<boolean>
  subscriptionKnown: Ref<boolean>
  showToastError: (message: string) => void
  markAwaitingWebsiteReturn: (kind?: AwaitingWebsiteReturnKind) => void
  loadSyncContext: () => Promise<void>
}

export type UseSettingsPageAccountApi = {
  loadAccountDevices: () => Promise<void>
  startRenameAccountDevice: (device: AccountDeviceListItem) => void
  cancelRenameAccountDevice: () => void
  preferredNameEditable: ComputedRef<boolean>
  loadPreferredName: () => Promise<void>
  startEditPreferredName: () => void
  cancelEditPreferredName: () => void
  savePreferredName: () => Promise<void>
  onPreferredNameBlur: () => void
  onPreferredNameKeydown: (event: KeyboardEvent) => void
  onPreferredNameDraftInput: (value: string) => void
  saveRenameAccountDevice: () => Promise<void>
  openRevokeDeviceDialog: (device: AccountDeviceListItem) => void
  closeRevokeDeviceDialog: () => void
  confirmRevokeAccountDevice: () => Promise<void>
  openManagePlanPortal: () => Promise<void>
  loadSubscriptionStatus: (options?: {
    forceRefresh?: boolean
    forceReason?:
      | 'user_explicit_retry'
      | 'post_checkout_return'
      | 'billing_portal_return'
      | 'sensitive_gate_check'
      | 'auth_401_recovery'
      | 'mutation_reconcile'
    reconcile?: boolean
  }) => Promise<void>
}

export function useSettingsPageAccount(
  deps: UseSettingsPageAccountDeps
): UseSettingsPageAccountApi {
  const {
    activeSection,
    signedIn,
    accountDevices,
    accountDevicesState,
    accountDevicesError,
    accountDevicesBusyId,
    accountDeviceRenameId,
    accountDeviceRenameDraft,
    accountDeviceRenameError,
    pendingRevokeDevice,
    revokeDeviceDialogOpen,
    revokeDeviceError,
    preferredName,
    preferredNameDraft,
    preferredNameError,
    preferredNameEditing,
    savingPreferredName,
    preferredNameInputRef,
    managePlanBusy,
    managePlanError,
    subscriptionState,
    subscriptionSnapshot,
    subscriptionIsPro,
    subscriptionKnown,
    showToastError,
    markAwaitingWebsiteReturn,
    loadSyncContext
  } = deps

  /**
   * 拉取正式账号设备列表（仅 account section；字段级失败可重试）。
   * 401 由 SW 收敛到 device_invalid；页面只展示错误、不自造清理。
   */
  async function loadAccountDevices(): Promise<void> {
    if (!sectionNeedsAccountDevices(activeSection.value)) {
      return
    }
    if (accountDevicesState.value !== 'ready') {
      accountDevicesState.value = 'loading'
    }
    accountDevicesError.value = ''
    try {
      const response = await listAccountDevices()
      if (!response.ok) {
        accountDevicesState.value = 'error'
        accountDevicesError.value = formatAccountDevicesError(response)
        // 正式会话 401：SW 已入队 device_invalid；会话 storage 变更再 settle，此处不清登录态
        return
      }
      accountDevices.value = response.devices
      accountDevicesState.value = 'ready'
    } catch {
      // 网络不确定：不清登录态
      accountDevicesState.value = 'error'
      accountDevicesError.value = formatAccountDevicesError({
        errorCode: 'ACCOUNT_DEVICES_FAILED',
        error: 'offline'
      })
    }
  }

  function startRenameAccountDevice(device: AccountDeviceListItem): void {
    accountDeviceRenameId.value = device.deviceId
    accountDeviceRenameDraft.value = device.name
    accountDeviceRenameError.value = ''
  }

  function cancelRenameAccountDevice(): void {
    accountDeviceRenameId.value = null
    accountDeviceRenameDraft.value = ''
    accountDeviceRenameError.value = ''
  }

  /** 有登录会话（含匿名试用）才可编辑称呼；未登录不假装已同步。 */
  const preferredNameEditable = computed(() => signedIn.value)

  /** 拉取账号称呼；未登录清空。代际失效有界重试 1 次；本机旧值不覆盖账号。 */
  async function loadPreferredName(): Promise<void> {
    if (!signedIn.value) {
      preferredName.value = ''
      return
    }
    try {
      const response = await fetchPreferredNameWithGenerationRetry({
        isStillEligible: () => signedIn.value === true
      })
      if (!response.ok) {
        // 保持现有缓存值；不装空成功
        return
      }
      preferredName.value = response.preferredName
    } catch {
      // 失败不覆盖已有展示
    }
  }

  /** 开始行内编辑称呼。 */
  function startEditPreferredName(): void {
    if (!preferredNameEditable.value || savingPreferredName.value) {
      return
    }
    preferredNameDraft.value = preferredName.value
    preferredNameError.value = ''
    preferredNameEditing.value = true
    void nextTick(() => {
      preferredNameInputRef.value?.focus()
      const el = preferredNameInputRef.value?.inputEl
      el?.select()
    })
  }

  /** 取消称呼编辑（Esc）；回滚草稿。 */
  function cancelEditPreferredName(): void {
    preferredNameEditing.value = false
    preferredNameDraft.value = preferredName.value
    preferredNameError.value = ''
  }

  /**
   * 保存称呼（空/纯空白 = 清空）。
   * pending 防重复；失败保留编辑态与草稿、行内显因、保存钮切重试；红叉不双报 toast。
   */
  async function savePreferredName(): Promise<void> {
    if (!preferredNameEditable.value || savingPreferredName.value) {
      return
    }
    const previous = preferredName.value
    const draft = normalizePreferredName(preferredNameDraft.value)
    if (draft === previous) {
      preferredNameEditing.value = false
      preferredNameError.value = ''
      return
    }
    savingPreferredName.value = true
    preferredNameError.value = ''
    try {
      const response = await updatePreferredName({ preferredName: draft })
      if (!response.ok) {
        // 失败：不回滚草稿、不退出编辑；原因贴保存钮旁；红叉单报
        preferredNameError.value = tAccountSyncError(response.errorCode)
        void nextTick(() => {
          triggerMicroConfirm('settings:rename-preferred-name-save', 'error', {
            label: t('micro_confirm_save_failed'),
            labelIcon: 'circle_alert',
            announce: preferredNameError.value
          })
        })
        return
      }
      preferredName.value = response.preferredName
      preferredNameEditing.value = false
      preferredNameDraft.value = response.preferredName
      preferredNameError.value = ''
      void nextTick(() => {
        triggerMicroConfirm('settings:rename-preferred-name', 'success', {
          label: t('micro_confirm_saved'),
          labelIcon: 'check',
          announce: t('settings_account_preferred_name')
        })
      })
    } catch {
      preferredNameError.value = t('settings_error_update')
      void nextTick(() => {
        triggerMicroConfirm('settings:rename-preferred-name-save', 'error', {
          label: t('micro_confirm_save_failed'),
          labelIcon: 'circle_alert',
          announce: preferredNameError.value
        })
      })
    } finally {
      savingPreferredName.value = false
    }
  }

  /**
   * 失焦：显式保存/取消钮已接线，失焦不再自动保存，
   * 避免点取消时 blur 抢先提交、失败态被冲掉。
   */
  function onPreferredNameBlur(): void {
    // 有意留空：编辑态只认 Enter / 保存钮 / Esc / 取消钮
  }

  /** 回车保存；Esc 取消。 */
  function onPreferredNameKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault()
      void savePreferredName()
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      cancelEditPreferredName()
    }
  }

  /** 草稿输入：硬挡超长（maxlength 外再截断防御）；改稿清失败态。 */
  function onPreferredNameDraftInput(value: string): void {
    preferredNameDraft.value =
      value.length > PREFERRED_NAME_MAX_LENGTH ? value.slice(0, PREFERRED_NAME_MAX_LENGTH) : value
    if (preferredNameError.value) {
      preferredNameError.value = ''
    }
  }

  async function saveRenameAccountDevice(): Promise<void> {
    const deviceId = accountDeviceRenameId.value
    if (!deviceId || accountDevicesBusyId.value) return
    const name = accountDeviceRenameDraft.value.trim()
    if (!name || name.length > 64) {
      accountDeviceRenameError.value = t('settings_account_devices_name_invalid')
      triggerMicroConfirm(`settings:rename-device-save:${deviceId}`, 'error', {
        label: t('micro_confirm_save_failed'),
        labelIcon: 'circle_alert',
        announce: accountDeviceRenameError.value
      })
      return
    }
    accountDevicesBusyId.value = deviceId
    accountDeviceRenameError.value = ''
    try {
      const response = await renameAccountDevice({ deviceId, name })
      if (!response.ok) {
        accountDeviceRenameError.value =
          response.error === 'invalid_name'
            ? t('settings_account_devices_name_invalid')
            : formatAccountDevicesError(response)
        triggerMicroConfirm(`settings:rename-device-save:${deviceId}`, 'error', {
          label: t('micro_confirm_save_failed'),
          labelIcon: 'circle_alert',
          announce: accountDeviceRenameError.value
        })
        return
      }
      accountDevices.value = accountDevices.value.map(d =>
        d.deviceId === deviceId ? response.device : d
      )
      cancelRenameAccountDevice()
      void nextTick(() => {
        triggerMicroConfirm(`settings:rename-device:${deviceId}`, 'success', {
          label: t('micro_confirm_saved'),
          labelIcon: 'check',
          announce: t('settings_account_devices_rename_save')
        })
      })
    } catch {
      accountDeviceRenameError.value = formatAccountDevicesError({
        errorCode: 'ACCOUNT_DEVICES_FAILED',
        error: 'offline'
      })
      triggerMicroConfirm(`settings:rename-device-save:${deviceId}`, 'error', {
        label: t('micro_confirm_save_failed'),
        labelIcon: 'circle_alert',
        announce: accountDeviceRenameError.value
      })
    } finally {
      accountDevicesBusyId.value = null
    }
  }

  function openRevokeDeviceDialog(device: AccountDeviceListItem): void {
    if (device.isCurrent) return
    pendingRevokeDevice.value = device
    revokeDeviceError.value = ''
    revokeDeviceDialogOpen.value = true
  }

  function closeRevokeDeviceDialog(): void {
    revokeDeviceDialogOpen.value = false
    pendingRevokeDevice.value = null
    revokeDeviceError.value = ''
  }

  async function confirmRevokeAccountDevice(): Promise<void> {
    const device = pendingRevokeDevice.value
    if (!device || accountDevicesBusyId.value) return
    accountDevicesBusyId.value = device.deviceId
    revokeDeviceError.value = ''
    try {
      const response = await revokeAccountDevice({ deviceId: device.deviceId })
      if (!response.ok) {
        // 失败留窗；专用错误通道（禁透传列表 accountDevicesError）
        revokeDeviceError.value = formatAccountDevicesError(response)
        return
      }
      accountDevices.value = accountDevices.value.filter(d => d.deviceId !== device.deviceId)
      closeRevokeDeviceDialog()
    } catch {
      revokeDeviceError.value = formatAccountDevicesError({
        errorCode: 'ACCOUNT_DEVICES_FAILED',
        error: 'offline'
      })
    } finally {
      accountDevicesBusyId.value = null
    }
  }

  /** 管理套餐：调 portal-session 后由 SW 打开链接。 */
  async function openManagePlanPortal(): Promise<void> {
    if (managePlanBusy.value) return
    managePlanBusy.value = true
    managePlanError.value = ''
    try {
      const response = await createBillingPortalSession()
      if (!response.ok) {
        managePlanError.value = tAccountSyncError(response.errorCode)
        return
      }
      markAwaitingWebsiteReturn('portal')
    } catch {
      managePlanError.value = t('settings_usage_manage_plan_failed')
    } finally {
      managePlanBusy.value = false
    }
  }

  /** 加载订阅快照（仅门禁用 isPro；升级走定价页，管理走 portal）。 */
  async function loadSubscriptionStatus(
    options: {
      forceRefresh?: boolean
      forceReason?:
        | 'user_explicit_retry'
        | 'post_checkout_return'
        | 'billing_portal_return'
        | 'sensitive_gate_check'
        | 'auth_401_recovery'
        | 'mutation_reconcile'
      reconcile?: boolean
    } = {}
  ): Promise<void> {
    const forceRefresh = options.forceRefresh === true
    if (subscriptionState.value !== 'ready') {
      subscriptionState.value = 'loading'
    }
    try {
      let response = await fetchSubscriptionStatus(
        forceRefresh || options.forceReason || options.reconcile
          ? {
              ...(forceRefresh || options.reconcile ? { refresh: true } : {}),
              ...(options.forceReason ? { forceReason: options.forceReason } : {}),
              ...(options.reconcile ? { reconcile: true } : {})
            }
          : undefined
      )
      // 代际失效：仍登录时有界重试 1 次，防身份胶囊永久卡死
      if (
        !response.ok &&
        response.error === 'session_generation_invalidated' &&
        signedIn.value === true
      ) {
        response = await fetchSubscriptionStatus({
          refresh: true,
          forceReason: 'auth_401_recovery'
        })
      }
      if (!response.ok) {
        if (response.error === 'session_generation_invalidated') {
          // 重试仍失效：静默对齐最新快照，不弹错、不猜 Free
          void loadSyncContext()
          return
        }
        subscriptionState.value = 'error'
        showToastError(tAccountSyncError(response.errorCode))
        return
      }
      let snapshot = response.snapshot
      if (!forceRefresh && !isSubscriptionSnapshotFresh(snapshot)) {
        try {
          const refreshed = await fetchSubscriptionStatus({ refresh: true })
          if (refreshed.ok) {
            snapshot = refreshed.snapshot
          }
        } catch {
          // 强制刷新失败：保留本次已读快照
        }
      }
      subscriptionSnapshot.value = snapshot
      subscriptionIsPro.value = snapshot.isPro
      subscriptionKnown.value = true
      subscriptionState.value = 'ready'
    } catch {
      subscriptionState.value = 'error'
      showToastError(t('settings_error_subscription_status'))
    }
  }
  return {
    loadAccountDevices,
    startRenameAccountDevice,
    cancelRenameAccountDevice,
    preferredNameEditable,
    loadPreferredName,
    startEditPreferredName,
    cancelEditPreferredName,
    savePreferredName,
    onPreferredNameBlur,
    onPreferredNameKeydown,
    onPreferredNameDraftInput,
    saveRenameAccountDevice,
    openRevokeDeviceDialog,
    closeRevokeDeviceDialog,
    confirmRevokeAccountDevice,
    openManagePlanPortal,
    loadSubscriptionStatus
  }
}
