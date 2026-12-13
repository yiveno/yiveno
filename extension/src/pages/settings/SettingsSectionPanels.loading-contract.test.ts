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
    selectionToolbarActions: refOf([
      { id: 'save' as const, visible: true },
      { id: 'note' as const, visible: true }
    ]),
    selectionToolbarSettingsRows: refOf([
      {
        kind: 'action' as const,
        action: { id: 'save' as const, visible: true },
        canMoveUp: false,
        canMoveDown: true
      },
      { kind: 'find' as const },
      {
        kind: 'action' as const,
        action: { id: 'note' as const, visible: true },
        canMoveUp: true,
        canMoveDown: false
      }
    ]),
    selectionToolbarActionsDisabled: refOf(false),
    savingSelectionToolbar: refOf(false),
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
    openSignOutDialog: vi.fn(),
    openDeleteAccountDialog: vi.fn(),
    loadAccountDevices: vi.fn(),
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
    handleSelectionToolbarActionVisibility: vi.fn(),
    handleSelectionToolbarActionMove: vi.fn(),
    handleChromeBookmarkSyncToggle: vi.fn(),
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
    expect(root.querySelector('.settings-value-slot--quota')).toBeTruthy()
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
    // 登录 CTA 槽恒在；pending 不填猜态文案（§5.6 规则 8/9）
    const signInSlot = root.querySelector('[data-testid="settings-sign-in-slot"]')
    expect(signInSlot).toBeTruthy()
    expect(signInSlot?.getAttribute('data-account-auth')).toBe('pending')
    expect(signInSlot?.textContent?.trim()).toBe('')
    // 节头动作槽恒在（禁标题随按钮显隐跳位）
    expect(root.querySelector('.settings-section-head__action-slot')).toBeTruthy()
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
    expect(root.textContent).toContain('settings_account_sign_out')
    expect(slot!.querySelector('.settings-section-head__action')).toBeTruthy()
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
    const signInSlotBefore = root.querySelector('[data-testid="settings-sign-in-slot"]')
    expect(signInSlotBefore).toBeTruthy()
    expect(signInSlotBefore?.getAttribute('data-account-auth')).toBe('pending')
    expect(signInSlotBefore?.textContent?.trim()).toBe('')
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
    const signInSlotAfter = root.querySelector('[data-testid="settings-sign-in-slot"]')
    expect(signInSlotAfter).toBe(signInSlotBefore)
    expect(signInSlotAfter?.getAttribute('data-account-auth')).toBe('signed_in')
    expect(signInSlotAfter?.textContent?.trim()).toBe('')
    expect(root.textContent).toContain('奇文')
    expect(root.querySelector('.settings-group__card')).toBeTruthy()
    const planChip = root.querySelector('.app-account-identity-chip')
    expect(planChip).toBeTruthy()
    expect(planChip?.classList.contains('app-account-identity-chip--pending')).toBe(false)
    expect(planChip?.textContent?.trim()).toBe('settings_subscription_tier_pro')
  })

  it('account unknown→未登录：确认后才填充登录入口，槽节点恒在', async () => {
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
    const signInSlot = root.querySelector('[data-testid="settings-sign-in-slot"]')
    expect(signInSlot).toBeTruthy()
    expect(signInSlot?.textContent?.trim()).toBe('')
    expect(root.querySelector('.settings-group__card')).toBeTruthy()

    authStateKnown.value = true
    accountSectionState.value = 'ready'
    await nextTick()

    expect(root.querySelector('[data-testid="settings-sign-in-slot"]')).toBe(signInSlot)
    expect(signInSlot?.getAttribute('data-account-auth')).toBe('signed_out')
    expect(root.textContent).toContain('settings_account_sign_in_hint')
    expect(root.textContent).toContain('nav_sign_in')
    expect(root.textContent).toContain('settings_account_details_heading')
    expect(root.textContent).toContain('settings_account_plan')
  })

  it('CLS·2 账户主卡：登录槽+名/邮箱行 settle 前后同节点，只填充不增删', async () => {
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

    const signInSlot = root.querySelector('[data-testid="settings-sign-in-slot"]')
    expect(signInSlot).toBeTruthy()
    expect(signInSlot?.getAttribute('data-account-auth')).toBe('pending')
    expect(root.textContent).toContain('settings_account_name')
    expect(root.textContent).toContain('settings_account_email')
    expect(root.textContent).not.toContain('nav_sign_in')

    signedIn.value = true
    authStateKnown.value = true
    accountSectionState.value = 'ready'
    accountDisplayName.value = '奇文'
    accountEmail.value = 'qiwen@example.com'
    await nextTick()

    // 红绿探针：槽节点恒在（非 v-if 重建）
    expect(root.querySelector('[data-testid="settings-sign-in-slot"]')).toBe(signInSlot)
    expect(signInSlot?.getAttribute('data-account-auth')).toBe('signed_in')
    expect(root.textContent).toContain('奇文')
    expect(root.textContent).toContain('qiwen@example.com')
    expect(root.textContent).toContain('settings_account_name')
    expect(root.textContent).toContain('settings_account_email')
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
      settingsState: refOf<LoadState>('loading'),
      selectionToolbarActionsDisabled: refOf(true)
    })
    const root = mountWithPage(page)
    await nextTick()

    expect(root.textContent).toContain('settings_toggle_selection_toolbar')
    expect(root.textContent).toContain('settings_capture_group_save')
    expect(root.textContent).toContain('settings_selection_toolbar_action_save')
    expect(root.textContent).toContain('settings_selection_toolbar_action_note')
    expect(root.textContent).toContain('settings_selection_toolbar_action_find')
    const switches = root.querySelectorAll('.app-switch')
    expect(switches.length).toBeGreaterThan(0)
    for (const el of switches) {
      expect((el as HTMLButtonElement).disabled).toBe(true)
    }
    const checkboxes = root.querySelectorAll(
      '.settings-selection-toolbar-actions input[type="checkbox"]'
    )
    expect(checkboxes.length).toBe(2)
    for (const el of checkboxes) {
      expect((el as HTMLInputElement).disabled).toBe(true)
    }
    expect(root.querySelector('.app-skeleton')).toBeNull()
  })

  it('capture：总开关关 → 动作列表禁用态同几何', async () => {
    const page = basePage({
      activeSection: refOf('capture'),
      settingsState: refOf<LoadState>('ready'),
      selectionToolbarEnabled: refOf(false),
      selectionToolbarActionsDisabled: refOf(true)
    })
    const root = mountWithPage(page)
    await nextTick()

    expect(root.querySelector('.settings-selection-toolbar-actions--disabled')).toBeTruthy()
    expect(root.textContent).toContain('settings_selection_toolbar_action_find')
    const checkboxes = root.querySelectorAll(
      '.settings-selection-toolbar-actions input[type="checkbox"]'
    )
    expect(checkboxes.length).toBe(2)
    for (const el of checkboxes) {
      expect((el as HTMLInputElement).disabled).toBe(true)
    }
  })
})
