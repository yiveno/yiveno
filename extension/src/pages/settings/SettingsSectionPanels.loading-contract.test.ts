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
  formatLocalizedDateTime: () => '',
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
    isAnonymous: refOf(false),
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
    hostedQuotaResetsAt: refOf<string | null>(null),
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
    syncLastPulledAt: refOf(null),
    pendingPushCount: refOf(0),
    localSyncableCount: refOf(0),
    uninstallSyncCautionKind: refOf('unknown'),
    syncProgressSlot: refOf(null),
    savingSync: refOf(false),
    signingOut: refOf(false),
    signingIn: refOf(false),
    runningIncrementalSync: refOf(false),
    exportWorking: refOf(false),
    restoreWorking: refOf(false),
    dataWorking: refOf(false),
    websiteAccountMismatch: refOf(false),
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
    savingSelectionToolbar: refOf(false),
    chromeBookmarkSyncEnabled: refOf(false),
    savingChromeBookmarkSync: refOf(false),
    showChromeBookmarkImportEntry: refOf(false),
    chromeBookmarkImportStatusKind: refOf('none'),
    chromeBookmarkImportStatusCopy: refOf(''),
    chromeBookmarkImportProgressValue: refOf(null),
    chromeBookmarkImportIsReimport: refOf(false),
    reimportChromeBookmarksBusy: refOf(false),
    reimportChromeBookmarksDone: refOf(false),
    reimportChromeBookmarksDoneText: refOf(''),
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
    savingUiLocale: refOf(false),
    savingColorMode: refOf(false),
    savingAccent: refOf(false),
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
    openBindOtpModal: vi.fn(),
    openSignOutDialog: vi.fn(),
    openDeleteAccountDialog: vi.fn(),
    loadAccountDevices: vi.fn(),
    openAccountDevicesSection: vi.fn(),
    startRenameAccountDevice: vi.fn(),
    cancelRenameAccountDevice: vi.fn(),
    saveRenameAccountDevice: vi.fn(),
    openRevokeDeviceDialog: vi.fn(),
    openManagePlanPortal: vi.fn(),
    handleSignIn: vi.fn(),
    handleSyncToggle: vi.fn(),
    handleRunIncrementalSync: vi.fn(),
    handleExportLocalMemory: vi.fn(),
    handleSelectionToolbarToggle: vi.fn(),
    handleChromeBookmarkSyncToggle: vi.fn(),
    handleImportChromeBookmarks: vi.fn(),
    handlePickRestoreBackupFile: vi.fn(),
    handleRestoreBackupFileSelected: vi.fn(),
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
    expect(root.querySelector('.settings-value-slot__line')).toBeTruthy()
    expect(root.querySelector('.app-skeleton')).toBeNull()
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
    const retry = Array.from(root.querySelectorAll('button')).find(btn =>
      (btn.textContent ?? '').includes('action_retry')
    )
    expect(retry).toBeTruthy()
    expect(root.querySelector('.app-skeleton')).toBeNull()
    retry?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(page.loadHostedQuota).toHaveBeenCalled()
  })

  it('capture pending：静态字段名在 DOM，开关禁用', async () => {
    const page = basePage({
      activeSection: refOf('capture'),
      settingsState: refOf<LoadState>('loading')
    })
    const root = mountWithPage(page)
    await nextTick()

    expect(root.textContent).toContain('settings_toggle_selection_toolbar')
    expect(root.textContent).toContain('settings_capture_group_save')
    const switches = root.querySelectorAll('.app-switch')
    expect(switches.length).toBeGreaterThan(0)
    for (const el of switches) {
      expect((el as HTMLButtonElement).disabled).toBe(true)
    }
    expect(root.querySelector('.app-skeleton')).toBeNull()
  })
})
