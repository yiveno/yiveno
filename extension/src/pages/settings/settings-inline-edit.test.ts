/**
 * 设置页 A3（账户称呼）与 A4（同步设备名称）内联编辑四态行为测试：
 * 逐项覆盖 点击进编辑 / 失焦自动保存 / Esc 取消恢复 / 失败原地红边+浮文不丢草稿。
 */
import { createApp, nextTick, ref, type App, type Ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const updatePreferredNameMock = vi.fn()
const renameAccountDeviceMock = vi.fn()

vi.mock('@/infrastructure/messaging/background-client', () => ({
  createBillingPortalSession: vi.fn(),
  fetchSubscriptionStatus: vi.fn(),
  listAccountDevices: vi.fn(),
  renameAccountDevice: (...args: unknown[]) => renameAccountDeviceMock(...args),
  revokeAccountDevice: vi.fn(),
  updatePreferredName: (...args: unknown[]) => updatePreferredNameMock(...args)
}))

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string, subs?: string[]) => (subs?.length ? `${key}:${subs.join(',')}` : key),
  getUILanguage: () => 'zh_CN'
}))

vi.mock('@/infrastructure/i18n/background-error', () => ({
  formatAccountDevicesError: (res: { errorCode?: string; error?: string }) =>
    `dev_err:${res.errorCode || res.error || 'unknown'}`,
  tAccountSyncError: (code?: string) => `sync_err:${code || 'unknown'}`
}))

vi.mock('@/infrastructure/i18n/format-vault-saved-at', () => ({
  formatLocalizedDateTime: () => '2026-12-23 06:45',
  formatVaultSavedAt: () => ''
}))

vi.mock('@/pages/settings/SettingsColorModePicker.vue', () => ({
  default: { name: 'SettingsColorModePicker', props: ['modelValue'], template: '<div />' }
}))
vi.mock('@/pages/settings/SettingsAccentPicker.vue', () => ({
  default: { name: 'SettingsAccentPicker', props: ['modelValue'], template: '<div />' }
}))

import SettingsSectionPanels from '@/pages/settings/SettingsSectionPanels.vue'
import { useSettingsPageAccount } from '@/pages/settings/use-settings-page-account'
import type { AccountDeviceListItem } from '@/core/messaging/account-sync-messages'

function refOf<T>(v: T): Ref<T> {
  return ref(v) as Ref<T>
}

describe('设置页 A3 称呼 & A4 设备名称内联编辑四态', () => {
  let app: App | null = null
  let host: HTMLElement | null = null

  beforeEach(() => {
    updatePreferredNameMock.mockReset()
    renameAccountDeviceMock.mockReset()
  })

  afterEach(() => {
    app?.unmount()
    app = null
    host?.remove()
    host = null
  })

  function mountAccountSection() {
    const activeSection = refOf<'account'>('account')
    const signedIn = refOf(true)
    const accountDevices = refOf<AccountDeviceListItem[]>([
      {
        deviceId: 'dev-1',
        name: 'MacBook Pro',
        platform: 'macOS',
        lastSeenAt: '2026-12-23T00:00:00.000Z',
        createdAt: '2026-01-01T00:00:00.000Z',
        extensionId: null,
        browserVersion: 'Chrome 148',
        isCurrent: true
      }
    ])
    const accountDevicesState = refOf<'loading' | 'ready' | 'error'>('ready')
    const accountDevicesError = refOf('')
    const accountDevicesBusyId = refOf<string | null>(null)
    const accountDeviceRenameId = refOf<string | null>(null)
    const accountDeviceRenameDraft = refOf('')
    const accountDeviceRenameError = refOf('')
    const preferredName = refOf('奇文')
    const preferredNameDraft = refOf('')
    const preferredNameError = refOf('')
    const preferredNameEditing = refOf(false)
    const savingPreferredName = refOf(false)

    const account = useSettingsPageAccount({
      activeSection,
      signedIn,
      accountDevices,
      accountDevicesState,
      accountDevicesError,
      accountDevicesBusyId,
      accountDeviceRenameId,
      accountDeviceRenameDraft,
      accountDeviceRenameError,
      pendingRevokeDevice: refOf(null),
      revokeDeviceDialogOpen: refOf(false),
      revokeDeviceError: refOf(''),
      preferredName,
      preferredNameDraft,
      preferredNameError,
      preferredNameEditing,
      savingPreferredName,
      preferredNameInputRef: refOf(null),
      managePlanBusy: refOf(false),
      managePlanError: refOf(''),
      subscriptionState: refOf<'loading' | 'ready' | 'error'>('ready'),
      subscriptionSnapshot: refOf(null),
      subscriptionIsPro: refOf(true),
      subscriptionKnown: refOf(true),
      showToastError: vi.fn(),
      markAwaitingWebsiteReturn: vi.fn(),
      loadSyncContext: vi.fn(async () => {})
    })

    const page = new Proxy(
      {
        activeSection,
        signedIn,
        authStateKnown: refOf(true),
        accountSectionState: refOf<'loading' | 'ready' | 'error'>('ready'),
        identityState: refOf('pro'),
        subscriptionKnown: refOf(true),
        subscriptionState: refOf<'loading' | 'ready' | 'error'>('ready'),
        subscriptionIsPro: refOf(true),
        subscriptionSnapshot: refOf(null),
        accountDisplayName: refOf('Quinn'),
        accountEmail: refOf('q@example.com'),
        preferredName,
        preferredNameDraft,
        preferredNameError,
        preferredNameEditing,
        savingPreferredName,
        accountDevices,
        accountDevicesState,
        accountDevicesError,
        accountDevicesBusyId,
        accountDeviceRenameId,
        accountDeviceRenameDraft,
        accountDeviceRenameError,
        restoreFileInputRef: refOf(null),
        dataWorking: refOf(false),
        signingOut: refOf(false),
        openingSignOut: refOf(false),
        savingSync: refOf(false),
        ...account,
        t: (key: string, subs?: string[]) => (subs?.length ? `${key}:${subs.join(',')}` : key)
      } as Record<string, unknown>,
      {
        get(target, prop, receiver) {
          if (prop in target) return Reflect.get(target, prop, receiver)
          if (typeof prop === 'string' && /^(handle|open|load)/.test(prop)) {
            const fn = vi.fn()
            target[prop] = fn
            return fn
          }
          const r = ref(null)
          target[prop as string] = r
          return r
        }
      }
    )

    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp(SettingsSectionPanels)
    app.config.warnHandler = () => undefined
    app.provide('settingsPage', page)
    app.mount(host)
    return {
      root: host,
      preferredName,
      preferredNameEditing,
      accountDevices,
      accountDeviceRenameId
    }
  }

  it('A3 账户称呼：点击 / Esc 取消 / 失焦保存 / 失败原地红边+浮文不丢草稿', async () => {
    const m = mountAccountSection()
    await nextTick()

    // 1) 点击进编辑 + Esc 取消恢复
    const trigger = m.root.querySelector(
      '[data-testid="settings-preferred-name-trigger"]'
    ) as HTMLButtonElement
    expect(trigger.textContent).toContain('奇文')
    trigger.click()
    await nextTick()

    const editorInput = m.root.querySelector(
      '[data-testid="settings-preferred-name-editor"] input'
    ) as HTMLInputElement
    expect(editorInput).toBeTruthy()
    editorInput.value = '临时名字'
    editorInput.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    editorInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    editorInput.dispatchEvent(new FocusEvent('blur', { bubbles: true }))
    await nextTick()
    expect(updatePreferredNameMock).not.toHaveBeenCalled()
    expect(m.preferredNameEditing.value).toBe(false)
    expect(m.preferredName.value).toBe('奇文')

    // 2) 保存失败：原地红边 + 浮文，草稿不丢，留在编辑态
    updatePreferredNameMock.mockResolvedValueOnce({ ok: false, errorCode: 'NETWORK' })
    ;(
      m.root.querySelector('[data-testid="settings-preferred-name-trigger"]') as HTMLButtonElement
    ).click()
    await nextTick()
    const inputFail = m.root.querySelector(
      '[data-testid="settings-preferred-name-editor"] input'
    ) as HTMLInputElement
    inputFail.value = '改名失败草稿'
    inputFail.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    inputFail.dispatchEvent(new FocusEvent('blur', { bubbles: true }))
    await vi.waitFor(() => {
      expect(
        m.root.querySelector('[data-testid="settings-preferred-name-error"]')?.textContent
      ).toContain('sync_err:NETWORK')
    })
    expect(m.preferredNameEditing.value).toBe(true)
    expect(inputFail.value).toBe('改名失败草稿')
    expect(inputFail.getAttribute('aria-invalid')).toBe('true')

    // 3) 失焦自动保存成功
    updatePreferredNameMock.mockResolvedValueOnce({ ok: true, preferredName: '阿文' })
    inputFail.value = '阿文'
    inputFail.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    inputFail.dispatchEvent(new FocusEvent('blur', { bubbles: true }))
    await vi.waitFor(() => {
      expect(m.preferredNameEditing.value).toBe(false)
      expect(m.preferredName.value).toBe('阿文')
    })
  })

  it('A4 同步设备名称：点击 / Esc 取消 / 失焦保存 / 失败原地红边+浮文且保留 meta 零位移', async () => {
    const m = mountAccountSection()
    await nextTick()

    // 1) 点击进编辑，下方 meta 与本设备徽章始终在 DOM（零位移）
    const trigger = m.root.querySelector(
      '[data-testid="settings-device-name-dev-1"]'
    ) as HTMLButtonElement
    expect(trigger.textContent).toContain('MacBook Pro')
    trigger.click()
    await nextTick()

    expect(m.root.querySelector('.settings-device-row__badge')).toBeTruthy()
    expect(m.root.querySelector('.settings-device-row__meta')).toBeTruthy()

    // Esc 取消恢复
    const editorInput = m.root.querySelector(
      '[data-testid="settings-device-editor-dev-1"] input'
    ) as HTMLInputElement
    editorInput.value = '撤回改名'
    editorInput.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    editorInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await nextTick()
    editorInput.dispatchEvent(new FocusEvent('blur', { bubbles: true }))
    await nextTick()
    expect(renameAccountDeviceMock).not.toHaveBeenCalled()
    expect(m.accountDeviceRenameId.value).toBeNull()

    // 2) 保存失败：原地红边 + 浮文，草稿不丢
    renameAccountDeviceMock.mockResolvedValueOnce({
      ok: false,
      errorCode: 'ACCOUNT_DEVICES_FAILED'
    })
    ;(
      m.root.querySelector('[data-testid="settings-device-name-dev-1"]') as HTMLButtonElement
    ).click()
    await nextTick()
    const inputFail = m.root.querySelector(
      '[data-testid="settings-device-editor-dev-1"] input'
    ) as HTMLInputElement
    inputFail.value = 'Studio Mac'
    inputFail.dispatchEvent(new Event('input', { bubbles: true }))
    await nextTick()
    inputFail.dispatchEvent(new FocusEvent('blur', { bubbles: true }))
    await vi.waitFor(() => {
      expect(
        m.root.querySelector('[data-testid="settings-device-error-dev-1"]')?.textContent
      ).toContain('dev_err:ACCOUNT_DEVICES_FAILED')
    })
    expect(m.accountDeviceRenameId.value).toBe('dev-1')
    expect(inputFail.value).toBe('Studio Mac')
    expect(inputFail.getAttribute('aria-invalid')).toBe('true')

    // 3) 失焦自动保存成功
    renameAccountDeviceMock.mockResolvedValueOnce({
      ok: true,
      device: {
        ...m.accountDevices.value[0],
        name: 'Studio Mac'
      }
    })
    inputFail.dispatchEvent(new FocusEvent('blur', { bubbles: true }))
    await vi.waitFor(() => {
      expect(m.accountDeviceRenameId.value).toBeNull()
      expect(m.accountDevices.value[0]?.name).toBe('Studio Mac')
    })
  })
})
