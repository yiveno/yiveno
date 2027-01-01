/**
 * 加载占位契约：pending 静态文案在 DOM；reject 无骨架且有重试。
 */
import { createApp, nextTick, ref, type App, type Ref } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string, substitutions?: string[]) =>
    substitutions?.length ? `${key}:${substitutions.join(',')}` : key,
  getUILanguage: () => 'en'
}))

vi.mock('@/infrastructure/i18n/format-vault-saved-at', () => ({
  /** 含时:分，供状态行完整时间契约断言（禁止 ellipsis 吃分钟） */
  formatLocalizedDateTime: () => 'Dec 23, 2026, 6:45 AM',
  formatVaultSavedAt: () => ''
}))

vi.mock('@/pages/settings/SettingsColorModePicker.vue', () => ({
  default: {
    name: 'SettingsColorModePicker',
    props: ['modelValue'],
    template: '<div class="stub-color-mode" />'
  }
}))

vi.mock('@/pages/settings/SettingsAccentPicker.vue', () => ({
  default: {
    name: 'SettingsAccentPicker',
    props: ['modelValue'],
    template: '<div class="stub-accent" />'
  }
}))

import SettingsSectionPanels from '@/pages/settings/SettingsSectionPanels.vue'

type LoadState = 'loading' | 'ready' | 'error'

function refOf<T>(value: T): Ref<T> {
  return ref(value) as Ref<T>
}

function basePage(overrides: Record<string, unknown> = {}) {
  const stubs: Record<string, unknown> = {
    activeSection: refOf('plan_usage'),
    settingsState: refOf<LoadState>('loading'),
    accountSectionState: refOf<LoadState>('ready'),
    settingsError: refOf(''),
    commandsState: refOf<LoadState>('ready'),
    commandsError: refOf(''),
    commandRows: refOf([]),
    signedIn: refOf(true),
    authStateKnown: refOf(true),
    identityState: refOf('free'),
    subscriptionKnown: refOf(true),
    subscriptionIsPro: refOf(false),
    subscriptionSnapshot: refOf(null),
    subscriptionState: refOf<LoadState>('ready'),
    hostedQuotaError: refOf(''),
    hostedQuotaState: refOf<LoadState>('loading'),
    hostedQuotaUsed: refOf<number | null>(null),
    hostedQuotaLimit: refOf<number | null>(null),
    hostedQuotaDailyUsed: refOf<number | null>(null),
    hostedQuotaDailyLimit: refOf<number | null>(null),
    trialLlmUsed: refOf<number | null>(null),
    trialLlmLimit: refOf<number | null>(null),
    trialEmbedRemaining: refOf<number | null>(null),
    trialEmbedLimit: refOf<number | null>(null),
    bookmarkInventoryCount: refOf<number | null>(null),
    excerptInventoryCount: refOf<number | null>(null),
    vaultInventoryError: refOf(''),
    syncStatusKnown: refOf(false),
    syncStatusState: refOf<LoadState>('loading'),
    syncStatusError: refOf(''),
    syncEnabled: refOf(false),
    syncRemoteCount: refOf(0),
    pendingPushCount: refOf(0),
    localSyncableCount: refOf(0),
    syncStatusView: refOf({ kind: 'empty' as const }),
    syncProgressPresentation: refOf({ mode: 'none' as const }),
    syncIconSpinning: refOf(false),
    syncRuntimeKnown: refOf(false),
    syncLastCompletedAtLabel: refOf(null),
    handleSyncStatusRefreshClick: vi.fn(),
    savingSync: refOf(false),
    syncToggleDisabled: refOf(false),
    signingOut: refOf(false),
    signingIn: refOf(false),
    runningIncrementalSync: refOf(false),
    exportWorking: refOf(false),
    restoreWorking: refOf(false),
    dataWorking: refOf(false),
    accountDisplayName: refOf(''),
    preferredName: refOf(''),
    preferredNameEditable: refOf(true),
    preferredNameEditing: refOf(false),
    preferredNameDraft: refOf(''),
    preferredNameError: refOf(''),
    preferredNameInputRef: refOf(null),
    savingPreferredName: refOf(false),
    startEditPreferredName: vi.fn(),
    cancelEditPreferredName: vi.fn(),
    savePreferredName: vi.fn(),
    onPreferredNameBlur: vi.fn(),
    onPreferredNameKeydown: vi.fn(),
    onPreferredNameDraftInput: vi.fn(),
    accountEmail: refOf(''),
    accountDevices: refOf([]),
    accountDevicesState: refOf<LoadState>('ready'),
    accountDevicesError: refOf(''),
    accountDevicesBusyId: refOf(null),
    accountDeviceRenameId: refOf(null),
    accountDeviceRenameDraft: refOf(''),
    accountDeviceRenameError: refOf(''),
    managePlanBusy: refOf(false),
    managePlanError: refOf(''),
    pricingUrl: refOf('https://yiveno.com/pricing'),
    faqUrl: refOf('https://yiveno.com/faq'),
    privacyPolicyUrl: refOf('https://yiveno.com/privacy'),
    supportUrl: refOf('https://yiveno.com/faq#contact'),
    termsOfServiceUrl: refOf('https://yiveno.com/terms'),
    selectionToolbarEnabled: refOf(true),
    selectionToolbarActions: refOf([
      { id: 'save' as const, visible: true },
      { id: 'find' as const, visible: true },
      { id: 'note' as const, visible: true }
    ]),
    selectionToolbarActionsDisabled: refOf(false),
    selectionAutoTitleEnabled: refOf(true),
    savingSelectionAutoTitle: refOf(false),
    selectionAutoTitleToggleDisabled: refOf(false),
    handleSelectionAutoTitleToggle: vi.fn(),
    savingSelectionToolbarActions: refOf(false),
    chromeBookmarkSyncEnabled: refOf(false),
    savingChromeBookmarkSync: refOf(false),
    chromeBookmarkImportStatusKind: refOf('none'),
    chromeBookmarkImportStatusCopy: refOf(''),
    chromeBookmarkImportProgressValue: refOf(null),
    aiFeaturesEnabled: refOf(true),
    contentExtractEnabled: refOf(false),
    contentExtractBeyondScanCapVisible: refOf(false),
    linkStatusSweepEnabled: refOf(true),
    mcpReadOnlyEnabled: refOf(false),
    recallOutcomePairSoftAdjustEnabled: refOf(true),
    dualThreadLocalLearningEnabled: refOf(false),
    dualThreadContributeAggregatesEnabled: refOf(false),
    dualThreadLearningSketch: refOf(null),
    dualThreadLearningLoading: refOf(false),
    dualThreadLearningError: refOf(''),
    dualThreadDeleteWorking: refOf(false),
    dualThreadDeleteError: refOf(''),
    dualThreadContributeDisabled: refOf(false),
    dualThreadContributeGateText: refOf(''),
    dualThreadLastContributionText: refOf(''),
    dualThreadLearningHasAttributions: refOf(false),
    voiceRecallOpenEnabled: refOf(true),
    savingVoiceRecallOpen: refOf(false),
    captureEchoEnabled: refOf(true),
    savingCaptureEcho: refOf(false),
    voiceResultNotificationEnabled: refOf(true),
    savingVoiceResultNotification: refOf(false),
    uiLocalePreference: refOf('system'),
    colorModePreference: refOf('system'),
    accentPreference: refOf('sage'),
    interfaceAnimationPreference: refOf('system'),
    savingUiLocale: refOf(false),
    savingColorMode: refOf(false),
    savingAccent: refOf(false),
    savingInterfaceAnimation: refOf(false),
    savingAiFeatures: refOf(false),
    savingContentExtract: refOf(false),
    savingLinkStatusSweep: refOf(false),
    savingMcpReadOnly: refOf(false),
    savingRecallOutcomeSoftAdjust: refOf(false),
    savingDualThreadLocalLearning: refOf(false),
    savingDualThreadContribute: refOf(false),
    openingSignOut: refOf(false),
    openingShortcuts: refOf(false),
    openShortcutsError: refOf(''),
    behaviorHistoryEnabled: refOf(false),
    savingBehaviorHistory: refOf(false),
    behaviorClearBusy: refOf(false),
    behaviorClearDone: refOf(false),
    behaviorImportStatusCopy: refOf(''),
    showBehaviorImportProgress: refOf(false),
    restoreFileInputRef: refOf(null),
    loadHostedQuota: vi.fn(),
    loadVaultInventoryCounts: vi.fn(),
    refreshSyncStatus: vi.fn(),
    loadUserSettings: vi.fn(),
    loadSyncContext: vi.fn(),
    loadCommands: vi.fn(),
    loadDualThreadLearningStatus: vi.fn(),
    openSettingsSection: vi.fn(),
    openSignOutDialog: vi.fn(),
    openDeleteAccountDialog: vi.fn(),
    loadAccountDevices: vi.fn(),
    startRenameAccountDevice: vi.fn(),
    cancelRenameAccountDevice: vi.fn(),
    onAccountDeviceRenameDraftInput: vi.fn(),
    saveRenameAccountDevice: vi.fn(),
    openRevokeDeviceDialog: vi.fn(),
    revokeDeviceError: refOf(''),
    openManagePlanPortal: vi.fn(),
    markAwaitingWebsiteReturn: vi.fn(),
    handleSignIn: vi.fn(),
    handleSyncToggle: vi.fn(),
    handleRunIncrementalSync: vi.fn(),
    handleExportLocalMemory: vi.fn(),
    handleSelectionToolbarActionToggle: vi.fn(),
    handleSelectionToolbarActionVisibility: vi.fn(),
    handleSelectionToolbarActionsReorder: vi.fn(),
    handleChromeBookmarkSyncToggle: vi.fn(),
    handlePickRestoreBackupFile: vi.fn(),
    handleRestoreBackupFileSelected: vi.fn(),
    pendingRestoreFile: refOf(null),
    restoreError: refOf(''),
    retryRestoreBackupFile: vi.fn(),
    handleAiFeaturesToggle: vi.fn(),
    handleContentExtractToggle: vi.fn(),
    handleLinkStatusSweepToggle: vi.fn(),
    handleMcpReadOnlyToggle: vi.fn(),
    handleRecallOutcomePairSoftAdjustToggle: vi.fn(),
    handleDualThreadLocalLearningToggle: vi.fn(),
    handleDualThreadContributeToggle: vi.fn(),
    handleDeleteDualThreadContributedSketches: vi.fn(),
    handleClearLocalRecallAdaptation: vi.fn(),
    handleClearLocalMemory: vi.fn(),
    handleDeleteCloudMemory: vi.fn(),
    handleBehaviorHistoryToggle: vi.fn(),
    handleClearBehaviorHistory: vi.fn(),
    handleVoiceRecallOpenToggle: vi.fn(),
    handleCaptureEchoToggle: vi.fn(),
    handleVoiceResultNotificationToggle: vi.fn(),
    handleUiLocalePreferenceChange: vi.fn(),
    handleColorModePreferenceChange: vi.fn(),
    handleAccentPreferenceChange: vi.fn(),
    handleInterfaceAnimationToggle: vi.fn(),
    handleOpenShortcutsPage: vi.fn(),
    t: (key: string, substitutions?: string[]) =>
      substitutions?.length ? `${key}:${substitutions.join(',')}` : key,
    ...overrides
  }

  return new Proxy(stubs, {
    get(target, prop, receiver) {
      if (prop in target) {
        return Reflect.get(target, prop, receiver)
      }
      if (typeof prop === 'string') {
        // 未列字段：函数 → vi.fn；其它 → ref(null)
        if (prop.startsWith('handle') || prop.startsWith('open') || prop.startsWith('load')) {
          const fn = vi.fn()
          target[prop] = fn
          return fn
        }
        const r = ref(null)
        target[prop] = r
        return r
      }
      return undefined
    }
  })
}

describe('SettingsSectionPanels 加载占位契约', () => {
  let app: App | null = null
  let host: HTMLElement | null = null

  afterEach(() => {
    app?.unmount()
    app = null
    host?.remove()
    host = null
  })

  function mountWithPage(page: ReturnType<typeof basePage>) {
    host = document.createElement('div')
    document.body.append(host)
    app = createApp(SettingsSectionPanels)
    app.config.warnHandler = () => undefined
    app.provide('settingsPage', page)
    app.mount(host)
    return host
  }

  it('plan_usage 套餐档位未就绪：数值槽占位，无 trial 冒充', async () => {
    const page = basePage({
      identityState: refOf('unknown'),
      authStateKnown: refOf(false),
      accountSectionState: refOf<LoadState>('loading'),
      subscriptionKnown: refOf(false),
      subscriptionState: refOf<LoadState>('loading')
    })
    const root = mountWithPage(page)
    await nextTick()

    expect(root.textContent).not.toContain('account_identity_trial')
    expect(root.querySelector('.app-account-identity-chip--pending')).toBeTruthy()
    expect(root.querySelector('.app-skeleton')).toBeNull()
  })

  it('plan_usage 身份未定：无「登录后配额」猜测文案，配额位同几何槽', async () => {
    const page = basePage({
      identityState: refOf('unknown'),
      signedIn: refOf(false),
      authStateKnown: refOf(false),
      accountSectionState: refOf<LoadState>('loading'),
      subscriptionKnown: refOf(false),
      subscriptionState: refOf<LoadState>('loading'),
      hostedQuotaState: refOf<LoadState>('loading')
    })
    const root = mountWithPage(page)
    await nextTick()

    expect(root.textContent).not.toContain('settings_ai_quota_sign_in')
    expect(root.textContent).not.toContain('settings_account_sign_in_hint')
    // pending 配额进 meter 同结构（条+主文案同行）
    expect(root.querySelector('.settings-quota-meter[data-quota-auth="pending"]')).toBeTruthy()
    expect(root.querySelector('.settings-quota-meter__row')).toBeTruthy()
  })

  it('plan_usage 已 settle 未登录：无档位文案、无 trial 冒充', async () => {
    const page = basePage({
      identityState: refOf('unknown'),
      signedIn: refOf(false),
      authStateKnown: refOf(true),
      accountSectionState: refOf<LoadState>('ready'),
      subscriptionKnown: refOf(false),
      subscriptionState: refOf<LoadState>('ready')
    })
    const root = mountWithPage(page)
    await nextTick()

    expect(root.textContent).not.toContain('account_identity_trial')
    expect(root.textContent).toContain('settings_account_sign_in_hint')
  })

  it('account 首帧 unknown：标题定版，不渲染未登录文案/登录按钮', async () => {
    const page = basePage({
      activeSection: refOf('account'),
      identityState: refOf('unknown'),
      signedIn: refOf(false),
      authStateKnown: refOf(false),
      accountSectionState: refOf<LoadState>('loading'),
      subscriptionKnown: refOf(false),
      subscriptionState: refOf<LoadState>('loading'),
      preferredNameEditable: refOf(false)
    })
    const root = mountWithPage(page)
    await nextTick()

    expect(root.textContent).toContain('settings_tab_account')
    expect(root.textContent).toContain('settings_account_details_heading')
    expect(root.textContent).toContain('settings_account_plan')
    expect(root.textContent).not.toContain('settings_account_sign_in_hint')
    expect(root.textContent).not.toContain('nav_sign_in')
    expect(root.textContent).not.toContain('account_identity_trial')
    expect(root.textContent).not.toContain('settings_subscription_tier_free')
    expect(root.textContent).not.toContain('settings_account_sign_out')
    // pending：不挂登录槽，避免空占高再塌缩（标题下方直接接详细信息）
    expect(root.querySelector('[data-testid="settings-sign-in-slot"]')).toBeNull()
    // 节头动作槽恒在（禁标题随按钮显隐跳位）
    expect(root.querySelector('.settings-section-head__action-slot')).toBeTruthy()
    // 称呼 pending：骨架在与 ready 同高的 preferred-name-value 容器内
    const preferredPending = root.querySelector(
      '.settings-preferred-name-value .settings-value-slot__line'
    )
    expect(preferredPending).toBeTruthy()
    expect(preferredPending?.closest('.settings-preferred-name-value')).toBeTruthy()
    // 称呼数值槽 + 套餐 chip pending 槽
    expect(root.querySelector('.settings-value-slot__line')).toBeTruthy()
    const planChip = root.querySelector('.app-account-identity-chip')
    expect(planChip?.classList.contains('app-account-identity-chip--pending')).toBe(true)
    expect(planChip?.querySelector('.app-account-identity-chip__slot')).toBeTruthy()
    expect(root.querySelector('.app-skeleton')).toBeNull()
  })

  it('account 标题行：action 槽恒在，auth settle 不改标题 DOM 几何锚点', async () => {
    const signedIn = refOf(false)
    const authStateKnown = refOf(false)
    const accountSectionState = refOf<LoadState>('loading')
    const page = basePage({
      activeSection: refOf('account'),
      signedIn,
      authStateKnown,
      accountSectionState,
      identityState: refOf('unknown'),
      preferredNameEditable: refOf(false),
      subscriptionKnown: refOf(false),
      subscriptionState: refOf<LoadState>('loading')
    })
    const root = mountWithPage(page)
    await nextTick()

    const head = root.querySelector('.settings-section-head')
    const title = root.querySelector('#settings-account-heading')
    const slot = root.querySelector('.settings-section-head__action-slot')
    expect(head).toBeTruthy()
    expect(title).toBeTruthy()
    expect(slot).toBeTruthy()
    expect(title!.parentElement).toBe(head)
    expect(slot!.parentElement).toBe(head)
    expect(title!.nextElementSibling).toBe(slot)
    expect(root.textContent).not.toContain('settings_account_sign_out')
    const titleTextBefore = title!.textContent
    const headClassBefore = head!.className

    signedIn.value = true
    authStateKnown.value = true
    accountSectionState.value = 'ready'
    await nextTick()

    expect(title!.textContent).toBe(titleTextBefore)
    expect(head!.className).toBe(headClassBefore)
    expect(root.querySelector('.settings-section-head__action-slot')).toBe(slot)
    expect(title!.nextElementSibling).toBe(slot)
    const signOutBtn = slot!.querySelector('.settings-section-head__action')
    expect(signOutBtn).toBeTruthy()
    expect(signOutBtn!.getAttribute('title')).toBe('settings_account_sign_out')
    expect(signOutBtn!.getAttribute('aria-label')).toBe('settings_account_sign_out')
  })

  it('account unknown→已登录：版式槽填充，仍无登录入口', async () => {
    const signedIn = refOf(false)
    const authStateKnown = refOf(false)
    const accountSectionState = refOf<LoadState>('loading')
    const preferredName = refOf('')
    const identityState = refOf('unknown')
    const subscriptionKnown = refOf(false)
    const subscriptionState = refOf<LoadState>('loading')
    const page = basePage({
      activeSection: refOf('account'),
      signedIn,
      authStateKnown,
      accountSectionState,
      preferredName,
      identityState,
      preferredNameEditable: refOf(false),
      subscriptionKnown,
      subscriptionState
    })
    const root = mountWithPage(page)
    await nextTick()

    const detailsBefore = root.querySelector('.settings-group__card')
    expect(detailsBefore).toBeTruthy()
    expect(root.textContent).not.toContain('settings_account_sign_in_hint')
    // pending 不挂槽：标题下直接详细信息，settle 到已登录仍无槽 → 零上跳
    expect(root.querySelector('[data-testid="settings-sign-in-slot"]')).toBeNull()
    const planChipPending = root.querySelector('.app-account-identity-chip--pending')
    expect(planChipPending).toBeTruthy()

    signedIn.value = true
    authStateKnown.value = true
    accountSectionState.value = 'ready'
    preferredName.value = '奇文'
    identityState.value = 'pro'
    subscriptionKnown.value = true
    subscriptionState.value = 'ready'
    await nextTick()

    expect(root.textContent).not.toContain('settings_account_sign_in_hint')
    expect(root.textContent).not.toContain('nav_sign_in')
    expect(root.querySelector('[data-testid="settings-sign-in-slot"]')).toBeNull()
    expect(root.textContent).toContain('奇文')
    expect(root.querySelector('.settings-group__card')).toBeTruthy()
    const planChip = root.querySelector('.app-account-identity-chip')
    expect(planChip).toBeTruthy()
    expect(planChip?.classList.contains('app-account-identity-chip--pending')).toBe(false)
    expect(planChip?.textContent?.trim()).toBe('settings_subscription_tier_pro')
  })

  it('account unknown→未登录：确认后才挂登录槽并填入口', async () => {
    const signedIn = refOf(false)
    const authStateKnown = refOf(false)
    const accountSectionState = refOf<LoadState>('loading')
    const identityState = refOf('unknown')
    const page = basePage({
      activeSection: refOf('account'),
      signedIn,
      authStateKnown,
      accountSectionState,
      identityState,
      preferredNameEditable: refOf(false),
      subscriptionKnown: refOf(false),
      subscriptionState: refOf<LoadState>('ready')
    })
    const root = mountWithPage(page)
    await nextTick()

    expect(root.textContent).not.toContain('settings_account_sign_in_hint')
    expect(root.querySelector('[data-testid="settings-sign-in-slot"]')).toBeNull()
    expect(root.querySelector('.settings-group__card')).toBeTruthy()

    authStateKnown.value = true
    accountSectionState.value = 'ready'
    await nextTick()

    const signInSlotAfter = root.querySelector('[data-testid="settings-sign-in-slot"]')
    expect(signInSlotAfter).toBeTruthy()
    expect(signInSlotAfter?.getAttribute('data-account-auth')).toBe('signed_out')
    expect(root.textContent).toContain('settings_account_sign_in_hint')
    expect(root.textContent).toContain('nav_sign_in')
    // 未登录确认后：详细信息整块不渲染（无空壳）
    expect(root.querySelector('[data-testid="settings-account-details"]')).toBeNull()
    expect(root.textContent).not.toContain('settings_account_details_heading')
    expect(root.textContent).not.toContain('settings_account_plan')
  })

  it('未登录不渲染详细信息块（称呼/名/邮箱/套餐）', async () => {
    const page = basePage({
      activeSection: refOf('account'),
      signedIn: refOf(false),
      authStateKnown: refOf(true),
      accountSectionState: refOf<LoadState>('ready'),
      identityState: refOf('unknown'),
      preferredNameEditable: refOf(false),
      subscriptionKnown: refOf(false),
      subscriptionState: refOf<LoadState>('ready')
    })
    const root = mountWithPage(page)
    await nextTick()

    expect(root.querySelector('[data-testid="settings-sign-in-slot"]')).toBeTruthy()
    expect(root.querySelector('[data-testid="settings-account-details"]')).toBeNull()
    expect(root.textContent).not.toContain('settings_account_details_heading')
    expect(root.textContent).not.toContain('settings_account_preferred_name')
    expect(root.textContent).not.toContain('settings_account_name')
    expect(root.textContent).not.toContain('settings_account_email')
    expect(root.textContent).not.toContain('settings_account_plan')
    // 设备区 / 删号区亦仅 signedIn
    expect(root.textContent).not.toContain('settings_account_devices_heading')
    expect(root.textContent).not.toContain('settings_privacy_delete_account')
  })

  it('CLS·2 账户主卡：pending/signed_in 均无登录槽；名/邮箱行只填充不增删', async () => {
    const signedIn = refOf(false)
    const authStateKnown = refOf(false)
    const accountSectionState = refOf<LoadState>('loading')
    const accountDisplayName = refOf('')
    const accountEmail = refOf('')
    const page = basePage({
      activeSection: refOf('account'),
      signedIn,
      authStateKnown,
      accountSectionState,
      accountDisplayName,
      accountEmail,
      identityState: refOf('unknown'),
      preferredNameEditable: refOf(false),
      subscriptionKnown: refOf(false),
      subscriptionState: refOf<LoadState>('loading')
    })
    const root = mountWithPage(page)
    await nextTick()

    expect(root.querySelector('[data-testid="settings-sign-in-slot"]')).toBeNull()
    expect(root.textContent).toContain('settings_account_name')
    expect(root.textContent).toContain('settings_account_email')
    expect(root.textContent).not.toContain('nav_sign_in')

    signedIn.value = true
    authStateKnown.value = true
    accountSectionState.value = 'ready'
    accountDisplayName.value = '奇文'
    accountEmail.value = 'qiwen@example.com'
    await nextTick()

    // 红绿探针：全程无登录槽（无空占高塌缩）；名/邮箱行只填充
    expect(root.querySelector('[data-testid="settings-sign-in-slot"]')).toBeNull()
    expect(root.textContent).toContain('奇文')
    expect(root.textContent).toContain('qiwen@example.com')
    expect(root.textContent).toContain('settings_account_name')
    expect(root.textContent).toContain('settings_account_email')
  })

  it('account loading + 快照值：称呼/用户名/邮箱直出，无骨架；编辑钮隐藏', async () => {
    const page = basePage({
      activeSection: refOf('account'),
      signedIn: refOf(true),
      authStateKnown: refOf(true),
      accountSectionState: refOf<LoadState>('loading'),
      preferredName: refOf('快照称呼'),
      accountDisplayName: refOf('快照用户'),
      accountEmail: refOf('snap@example.com'),
      preferredNameEditable: refOf(true),
      identityState: refOf('pro'),
      subscriptionKnown: refOf(true),
      subscriptionState: refOf<LoadState>('ready')
    })
    const root = mountWithPage(page)
    await nextTick()

    expect(root.querySelector('[data-testid="settings-preferred-name-skeleton"]')).toBeNull()
    expect(root.querySelector('[data-testid="settings-account-name-skeleton"]')).toBeNull()
    expect(root.querySelector('[data-testid="settings-account-email-skeleton"]')).toBeNull()
    expect(root.textContent).toContain('快照称呼')
    expect(root.textContent).toContain('快照用户')
    expect(root.textContent).toContain('snap@example.com')
    expect(root.querySelector('[aria-label="settings_account_preferred_name_edit"]')).toBeNull()
    // subscriptionKnown → 套餐非 pending
    const planChip = root.querySelector('.app-account-identity-chip')
    expect(planChip?.classList.contains('app-account-identity-chip--pending')).toBe(false)
  })

  it('account loading + 无快照：称呼/用户名/邮箱仍骨架', async () => {
    const page = basePage({
      activeSection: refOf('account'),
      signedIn: refOf(true),
      authStateKnown: refOf(true),
      accountSectionState: refOf<LoadState>('loading'),
      preferredName: refOf(''),
      accountDisplayName: refOf(''),
      accountEmail: refOf(''),
      preferredNameEditable: refOf(true),
      identityState: refOf('unknown'),
      subscriptionKnown: refOf(false),
      subscriptionState: refOf<LoadState>('loading')
    })
    const root = mountWithPage(page)
    await nextTick()

    expect(root.querySelector('[data-testid="settings-preferred-name-skeleton"]')).toBeTruthy()
    expect(root.querySelector('[data-testid="settings-account-name-skeleton"]')).toBeTruthy()
    expect(root.querySelector('[data-testid="settings-account-email-skeleton"]')).toBeTruthy()
  })

  it('account ready 空值：显示缺省符，不猜测', async () => {
    const page = basePage({
      activeSection: refOf('account'),
      signedIn: refOf(true),
      authStateKnown: refOf(true),
      accountSectionState: refOf<LoadState>('ready'),
      preferredName: refOf(''),
      accountDisplayName: refOf(''),
      accountEmail: refOf(''),
      preferredNameEditable: refOf(true),
      identityState: refOf('free'),
      subscriptionKnown: refOf(true),
      subscriptionState: refOf<LoadState>('ready')
    })
    const root = mountWithPage(page)
    await nextTick()

    expect(root.querySelector('[data-testid="settings-preferred-name-skeleton"]')).toBeNull()
    expect(root.textContent).toContain('settings_account_preferred_name_placeholder')
    expect(root.querySelectorAll('.settings-value-empty').length).toBeGreaterThanOrEqual(2)
    expect(root.querySelector('[aria-label="settings_account_preferred_name_edit"]')).toBeTruthy()
  })

  it('设备行本设备徽章：仅 isCurrent 渲染，非本设备无空槽', async () => {
    const page = basePage({
      activeSection: refOf('account'),
      signedIn: refOf(true),
      authStateKnown: refOf(true),
      accountSectionState: refOf<LoadState>('ready'),
      accountDevicesState: refOf<LoadState>('ready'),
      accountDevices: refOf([
        {
          deviceId: 'dev-current',
          name: 'This Mac',
          platform: 'macOS',
          lastSeenAt: '2026-12-23T00:00:00.000Z',
          createdAt: '2026-01-01T00:00:00.000Z',
          extensionId: null,
          browserVersion: 'Chrome 131',
          isCurrent: true
        },
        {
          deviceId: 'dev-other',
          name: 'Other PC',
          platform: 'Windows',
          lastSeenAt: '2026-12-22T00:00:00.000Z',
          createdAt: '2026-02-01T00:00:00.000Z',
          extensionId: null,
          browserVersion: 'Edge 131',
          isCurrent: false
        }
      ])
    })
    const root = mountWithPage(page)
    await nextTick()

    const rows = root.querySelectorAll('.settings-device-row')
    expect(rows.length).toBe(2)

    const badges = root.querySelectorAll('.settings-device-row__badge')
    expect(badges.length).toBe(1)
    expect(badges[0]?.textContent?.trim()).toBe('settings_account_devices_current')

    const currentRow = [...rows].find(row => row.textContent?.includes('This Mac'))
    const otherRow = [...rows].find(row => row.textContent?.includes('Other PC'))
    expect(currentRow?.querySelector('.settings-device-row__badge')).toBeTruthy()
    expect(otherRow?.querySelector('.settings-device-row__badge')).toBeNull()
  })

  it('plan_usage pending：分组标题静态文案在 DOM，无 AppSkeleton', async () => {
    const page = basePage()
    const root = mountWithPage(page)
    await nextTick()

    expect(root.textContent).toContain('settings_usage_current_plan')
    expect(root.textContent).toContain('settings_usage_limits')
    expect(root.textContent).toContain('settings_usage_vault')
    expect(root.textContent).toContain('settings_usage_vault_bookmarks')
    expect(root.textContent).toContain('settings_usage_vault_excerpts')
    expect(root.querySelector('.app-skeleton')).toBeNull()
    expect(root.innerHTML).not.toMatch(/app-skeleton/i)
  })

  it('plan_usage 配额 reject：字段级错误 + 重试，无骨架残留', async () => {
    const page = basePage({
      hostedQuotaError: refOf('settings_ai_quota_failed'),
      hostedQuotaState: refOf<LoadState>('error')
    })
    const root = mountWithPage(page)
    await nextTick()

    expect(root.textContent).toContain('settings_ai_quota_failed')
    const retry = Array.from(root.querySelectorAll('button')).find(
      btn => btn.getAttribute('aria-label') === 'action_retry'
    )
    expect(retry).toBeTruthy()
    expect(root.querySelector('.app-skeleton')).toBeNull()
    retry?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(page.loadHostedQuota).toHaveBeenCalled()
  })

  it('capture pending：静态字段名在 DOM，三标签禁用', async () => {
    const page = basePage({
      activeSection: refOf('capture'),
      settingsState: refOf<LoadState>('loading'),
      selectionToolbarActionsDisabled: refOf(true)
    })
    const root = mountWithPage(page)
    await nextTick()

    expect(root.textContent).toContain('settings_toggle_selection_toolbar')
    expect(root.textContent).toContain('settings_toggle_selection_auto_title')
    expect(root.textContent).toContain('settings_capture_group_save')
    expect(root.textContent).toContain('settings_selection_toolbar_action_save')
    expect(root.textContent).toContain('settings_selection_toolbar_action_note')
    expect(root.textContent).toContain('settings_selection_toolbar_action_find')
    expect(root.querySelector('.toolbar')).toBeTruthy()
    const chips = root.querySelectorAll('.action-button--labeled')
    expect(chips.length).toBe(3)
    for (const el of chips) {
      expect((el as HTMLButtonElement).disabled).toBe(true)
    }
    expect(root.querySelector('.app-skeleton')).toBeNull()
  })

  it('capture：全取消 → 无已关闭文案；标签仍可点（未 disabled 时）', async () => {
    const page = basePage({
      activeSection: refOf('capture'),
      settingsState: refOf<LoadState>('ready'),
      selectionToolbarEnabled: refOf(false),
      selectionToolbarActions: refOf([
        { id: 'save' as const, visible: false },
        { id: 'find' as const, visible: false },
        { id: 'note' as const, visible: false }
      ]),
      selectionToolbarActionsDisabled: refOf(false)
    })
    const root = mountWithPage(page)
    await nextTick()

    expect(root.textContent).not.toContain('settings_selection_toolbar_closed')
    expect(root.textContent).toContain('settings_selection_toolbar_action_find')
    expect(root.querySelector('.toolbar')).toBeTruthy()
    const chips = root.querySelectorAll('.action-button--labeled')
    expect(chips.length).toBe(3)
    for (const el of chips) {
      expect((el as HTMLButtonElement).disabled).toBe(false)
      expect(el.classList.contains('is-off')).toBe(true)
    }
  })

  it('sync counted：有进度条；阶段名 + processed/total；无 SCALE/百分比折算', async () => {
    const syncStatusView = refOf<{ kind: string; lastCompletedAt?: string }>({
      kind: 'running'
    })
    const syncProgressPresentation = refOf({
      mode: 'counted' as const,
      phase: 'align_merge' as const,
      phaseGroup: 'align' as const,
      processed: 12,
      total: 78,
      ratio: 12 / 78
    })
    const page = basePage({
      activeSection: refOf('sync'),
      settingsState: refOf<LoadState>('ready'),
      signedIn: refOf(true),
      syncEnabled: refOf(true),
      syncStatusView,
      syncProgressPresentation,
      subscriptionIsPro: refOf(true),
      subscriptionKnown: refOf(true)
    })
    const root = mountWithPage(page)
    await nextTick()

    expect(root.querySelector('[data-testid="settings-sync-meter"]')).toBeTruthy()
    expect(root.querySelector('[data-testid="settings-sync-progress"]')).toBeTruthy()
    expect(root.querySelector('[data-testid="settings-sync-spinner"]')).toBeNull()
    const text = root.querySelector('.settings-sync-status-row__text')?.textContent ?? ''
    // t mock：key:phaseLabel,processed,total
    expect(text).toContain('settings_sync_progress_phase_counts')
    expect(text).toContain('settings_sync_phase_align')
    expect(text).toContain('12,78')
    expect(text).not.toMatch(/1000|%/)
  })

  it('sync 未知段：中间槽空置无 spinner 无条；阶段文案；无合成计数', async () => {
    const syncStatusView = refOf<{ kind: string; lastCompletedAt?: string }>({
      kind: 'running'
    })
    const syncProgressPresentation = refOf({
      mode: 'unknown' as const,
      phase: 'pull' as const,
      phaseGroup: 'pull' as const
    })
    const page = basePage({
      activeSection: refOf('sync'),
      settingsState: refOf<LoadState>('ready'),
      signedIn: refOf(true),
      syncEnabled: refOf(true),
      syncStatusView,
      syncProgressPresentation,
      subscriptionIsPro: refOf(true),
      subscriptionKnown: refOf(true)
    })
    const root = mountWithPage(page)
    await nextTick()

    expect(root.querySelector('[data-testid="settings-sync-meter"]')).toBeTruthy()
    expect(root.querySelector('[data-testid="settings-sync-progress"]')).toBeNull()
    expect(root.querySelector('[data-testid="settings-sync-spinner"]')).toBeNull()
    expect(root.querySelector('.settings-sync-status-row AppSpinner')).toBeNull()
    const text = root.querySelector('.settings-sync-status-row__text')?.textContent ?? ''
    expect(text).toContain('settings_sync_phase_pull')
    expect(text).not.toMatch(/\d+\s*\/\s*\d+/)
  })

  it('sync 满条收起：unknown 阶段文案无条无计数；无中间 spinner', async () => {
    const syncStatusView = refOf<{ kind: string; lastCompletedAt?: string }>({
      kind: 'running'
    })
    const syncProgressPresentation = refOf({
      mode: 'unknown' as const,
      phase: 'align_merge' as const,
      phaseGroup: 'align' as const,
      collapsedFullLatch: {
        phase: 'align_merge' as const,
        processed: 80,
        total: 80
      }
    })
    const page = basePage({
      activeSection: refOf('sync'),
      settingsState: refOf<LoadState>('ready'),
      signedIn: refOf(true),
      syncEnabled: refOf(true),
      syncStatusView,
      syncProgressPresentation,
      syncIconSpinning: refOf(true),
      subscriptionIsPro: refOf(true),
      subscriptionKnown: refOf(true)
    })
    const root = mountWithPage(page)
    await nextTick()

    expect(root.querySelector('[data-testid="settings-sync-progress"]')).toBeNull()
    expect(root.querySelector('[data-testid="settings-sync-spinner"]')).toBeNull()
    const text = root.querySelector('.settings-sync-status-row__text')?.textContent ?? ''
    expect(text).toContain('settings_sync_phase_align')
    expect(text).not.toMatch(/80/)
    const refresh = root.querySelector('.settings-sync-status-row__refresh')
    expect(refresh?.classList.contains('settings-sync-status-row__refresh--spinning')).toBe(true)
  })

  it('sync 状态行三态：空闲 / 未知空槽 / counted 条——行高与 meter 槽同位', async () => {
    const syncStatusView = refOf<{ kind: string; lastCompletedAt?: string }>({
      kind: 'last',
      lastCompletedAt: '2026-12-20T00:00:00.000Z'
    })
    const syncProgressPresentation = refOf<{
      mode: string
      phase?: string
      phaseGroup?: string
      processed?: number
      total?: number
      ratio?: number
    }>({ mode: 'none' })
    const page = basePage({
      activeSection: refOf('sync'),
      settingsState: refOf<LoadState>('ready'),
      signedIn: refOf(true),
      syncEnabled: refOf(true),
      syncStatusView,
      syncProgressPresentation,
      subscriptionIsPro: refOf(true),
      subscriptionKnown: refOf(true)
    })
    const root = mountWithPage(page)
    await nextTick()

    const row = root.querySelector('[data-testid="settings-sync-status-row"]') as HTMLElement | null
    expect(row).toBeTruthy()
    expect(root.querySelector('[data-testid="settings-sync-progress"]')).toBeNull()
    expect(root.querySelector('[data-testid="settings-sync-spinner"]')).toBeNull()
    const textIdle = root.querySelector('.settings-sync-status-row__text')?.textContent ?? ''
    // 完整日期+时:分进 DOM；CSS 禁 ellipsis（见 geometry 契约）
    expect(textIdle).toContain('settings_sync_last_pulled')
    expect(textIdle).toContain('Dec 23, 2026, 6:45 AM')
    expect(textIdle).toMatch(/6:45/)
    const heightIdle = row!.getBoundingClientRect().height
    const meterIdle = root.querySelector('[data-testid="settings-sync-meter"]')

    syncStatusView.value = { kind: 'running' }
    syncProgressPresentation.value = {
      mode: 'unknown',
      phase: 'align_merge',
      phaseGroup: 'align'
    }
    await nextTick()
    const meterUnknown = root.querySelector('[data-testid="settings-sync-meter"]')
    expect(meterUnknown).toBeTruthy()
    expect(meterUnknown).toBe(meterIdle)
    expect(root.querySelector('[data-testid="settings-sync-spinner"]')).toBeNull()
    expect(root.querySelector('[data-testid="settings-sync-progress"]')).toBeNull()
    const textUnknown = root.querySelector('.settings-sync-status-row__text')?.textContent ?? ''
    expect(textUnknown).toContain('settings_sync_phase_align')
    expect(textUnknown).not.toMatch(/\d+\s*\/\s*\d+/)
    const heightUnknown = row!.getBoundingClientRect().height

    syncProgressPresentation.value = {
      mode: 'counted',
      phase: 'push',
      phaseGroup: 'push',
      processed: 2,
      total: 5,
      ratio: 0.4
    }
    await nextTick()
    expect(root.querySelector('[data-testid="settings-sync-meter"]')).toBe(meterUnknown)
    expect(root.querySelector('[data-testid="settings-sync-progress"]')).toBeTruthy()
    expect(root.querySelector('[data-testid="settings-sync-spinner"]')).toBeNull()
    const heightBar = row!.getBoundingClientRect().height

    expect(heightUnknown).toBe(heightIdle)
    expect(heightBar).toBe(heightIdle)
    if (heightIdle > 0) {
      expect(heightIdle).toBe(40)
    }
  })

  it('data_management：mediaUsage error 态明示不可用文案，提示行恒在', async () => {
    const mediaUsageState = refOf<LoadState>('error')
    const page = basePage({
      activeSection: refOf('data_management'),
      settingsState: refOf<LoadState>('ready'),
      mediaUsageState,
      mediaUsageTotalBytes: refOf(null),
      mediaUsageBlobCount: refOf(null),
      mediaUsageSoftQuotaBytes: refOf(null),
      mediaUsageOverSoftQuota: refOf(false)
    })
    const root = mountWithPage(page)
    await nextTick()

    const hint = root.querySelector('[data-testid="settings-media-usage-hint"]')
    expect(hint).toBeTruthy()
    expect(hint?.textContent).toContain('settings_media_usage_unavailable')
    expect(root.textContent).toContain('settings_media_usage_label')

    mediaUsageState.value = 'loading'
    await nextTick()
    expect(
      root.querySelector('[data-testid="settings-media-usage-hint"]')?.textContent?.trim()
    ).toBe('—')

    mediaUsageState.value = 'ready'
    ;(page.mediaUsageTotalBytes as Ref<number | null>).value = 1024
    ;(page.mediaUsageBlobCount as Ref<number | null>).value = 1
    ;(page.mediaUsageSoftQuotaBytes as Ref<number | null>).value = 500 * 1024 * 1024
    await nextTick()
    expect(root.querySelector('[data-testid="settings-media-usage-hint"]')?.textContent).toContain(
      'settings_media_usage_detail'
    )
  })
})
