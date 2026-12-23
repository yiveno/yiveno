/**
 * 退出弹窗：三分支文案/按钮、状态未知不按已同步、同步失败不清空、导出失败不清空。
 */
import { effectScope, type EffectScope } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const fetchAuthStateMock = vi.hoisted(() => vi.fn())
const fetchSyncStatusMock = vi.hoisted(() => vi.fn())
const fetchSubscriptionStatusMock = vi.hoisted(() => vi.fn())
const fetchUserSettingsMock = vi.hoisted(() => vi.fn())
const fetchExtensionCommandsMock = vi.hoisted(() => vi.fn())
const fetchChromeBookmarkImportStatusMock = vi.hoisted(() => vi.fn())
const fetchBehaviorHistoryImportStatusMock = vi.hoisted(() => vi.fn())
const fetchLoginMigrationStatusMock = vi.hoisted(() => vi.fn())
const fetchAiHostedQuotaMock = vi.hoisted(() => vi.fn())
const authSignOutMock = vi.hoisted(() => vi.fn())
const runIncrementalMemorySyncMock = vi.hoisted(() => vi.fn())
const setSyncEnabledMock = vi.hoisted(() => vi.fn())
const assembleBackupMock = vi.hoisted(() => vi.fn())
const downloadBackupMock = vi.hoisted(() => vi.fn())
const assembleSignOutZipMock = vi.hoisted(() => vi.fn())
const acquireSaveFilePickerHandleMock = vi.hoisted(() => vi.fn())
const writeBytesToSaveFileHandleMock = vi.hoisted(() => vi.fn())
const triggerBinaryDownloadMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/messaging/background-client', () => ({
  ackPrivacyNotice: vi.fn(),
  authSignIn: vi.fn(),
  authSignOut: (...args: unknown[]) => authSignOutMock(...args),
  clearLocalMemory: vi.fn(),
  clearLocalRecallAdaptation: vi.fn(),
  deleteAccount: vi.fn(),
  deleteCloudMemory: vi.fn(),
  clearBehaviorHistoryMessage: vi.fn(),
  ensureChromeBookmarksImportedMessage: vi.fn(),
  fetchBehaviorHistoryImportStatus: (...args: unknown[]) =>
    fetchBehaviorHistoryImportStatusMock(...args),
  importBehaviorHistoryMessage: vi.fn(),
  fetchAuthState: (...args: unknown[]) => fetchAuthStateMock(...args),
  fetchChromeBookmarkImportStatus: (...args: unknown[]) =>
    fetchChromeBookmarkImportStatusMock(...args),
  fetchExtensionCommands: (...args: unknown[]) => fetchExtensionCommandsMock(...args),
  fetchSubscriptionStatus: (...args: unknown[]) => fetchSubscriptionStatusMock(...args),
  fetchSyncStatus: (...args: unknown[]) => fetchSyncStatusMock(...args),
  fetchUserSettings: (...args: unknown[]) => fetchUserSettingsMock(...args),
  listMemoryItems: vi.fn(),
  listAccountDevices: vi.fn(async () => ({ ok: true, devices: [], currentDeviceId: null })),
  renameAccountDevice: vi.fn(),
  revokeAccountDevice: vi.fn(),
  createBillingPortalSession: vi.fn(),
  openChromeShortcutsPage: vi.fn(),
  fetchAiHostedQuota: (...args: unknown[]) => fetchAiHostedQuotaMock(...args),
  fetchDualThreadLearningStatus: vi.fn(async () => ({ ok: false })),
  deleteDualThreadContributedSketches: vi.fn(),
  setSyncEnabled: (...args: unknown[]) => setSyncEnabledMock(...args),
  setMcpReadOnly: vi.fn(),
  runIncrementalMemorySync: (...args: unknown[]) => runIncrementalMemorySyncMock(...args),
  updateUserSettings: vi.fn(),
  importLocalMemory: vi.fn(),
  fetchLoginMigrationStatus: (...args: unknown[]) => fetchLoginMigrationStatusMock(...args),
  resolveLoginMigration: vi.fn()
}))

vi.mock('@/application/capture/assemble-local-memory-export', () => ({
  assembleCurrentOwnerLocalMemoryBackup: (...args: unknown[]) => assembleBackupMock(...args)
}))

vi.mock('@/application/capture/assemble-sign-out-preservation-export', () => ({
  assembleSignOutPreservationZip: (...args: unknown[]) => assembleSignOutZipMock(...args),
  signOutPreservationZipFilename: () => 'yiveno-sign-out-preservation.zip'
}))

vi.mock('@/infrastructure/browser/download-local-memory-envelope', () => ({
  downloadLocalMemoryBackup: (...args: unknown[]) => downloadBackupMock(...args),
  localMemoryBackupFilename: () => 'yiveno-memory-export.json'
}))

vi.mock('@/infrastructure/browser/save-binary-file', () => ({
  acquireSaveFilePickerHandle: (...args: unknown[]) => acquireSaveFilePickerHandleMock(...args),
  writeBytesToSaveFileHandle: (...args: unknown[]) => writeBytesToSaveFileHandleMock(...args),
  triggerBinaryDownload: (...args: unknown[]) => triggerBinaryDownloadMock(...args)
}))

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string, subs?: string[]) => (subs?.length ? `${key}:${subs.join(',')}` : key)
}))

vi.mock('@/infrastructure/i18n/background-error', () => ({
  formatAccountDevicesError: (input: { errorCode: string; error?: string }) =>
    input.error ? `${input.errorCode}:${input.error}` : input.errorCode,
  tAccountSyncError: (code: string) => code,
  tChromeBookmarkImportError: (code: string) => code,
  tCommandsError: (code: string) => code,
  tImportError: (code: string) => code,
  tLocalMemoryImportError: (code: string) => code,
  tSettingsError: (code: string) => code
}))

vi.mock('@/ui/use-app-toast', () => ({
  useAppToast: () => ({
    success: vi.fn(),
    error: vi.fn()
  })
}))

vi.mock('@/infrastructure/auth/watch-auth-session-storage', () => ({
  watchAuthSessionStorage: () => () => {}
}))

vi.mock('@/infrastructure/browser/browser-online', () => ({
  readBrowserOnline: () => true
}))

vi.mock('@/infrastructure/browser/website-page', () => ({
  getWebsiteBaseUrl: () => 'https://yiveno.com'
}))

import { useSettingsPage } from '@/pages/settings/use-settings-page'

type Harness = {
  api: ReturnType<typeof useSettingsPage>
  scope: EffectScope
}

function mountPage(): Harness {
  const scope = effectScope()
  const api = scope.run(() => useSettingsPage())!
  return { api, scope }
}

function okAuthState(overrides?: Record<string, unknown>) {
  return {
    ok: true,
    signedIn: true,
    email: 'a@example.com',
    displayName: 'A',
    binding: { accountId: 'acc-1' },
    syncPrefs: { enabled: true },
    ...overrides
  }
}

function okSyncStatus(overrides?: Record<string, unknown>) {
  return {
    ok: true,
    syncEnabled: true,
    localCount: 2,
    accountOwnerCount: 2,
    localProfileOwnerCount: 0,
    remoteCount: 2,
    pendingPushCount: 0,
    localSyncableCount: 2,
    localProfileSyncableCount: 0,
    bookmarkNoteCount: 0,
    localOnlyPreferenceCount: 0,
    pendingPreferenceCount: 0,
    pendingBookmarkNoteCount: 0,
    localProfilePreferenceCount: 0,
    localProfileBookmarkNoteCount: 0,
    pendingImageCount: 0,
    localProfileImageCount: 0,
    unpreservableImageCount: 0,
    imagePrivacyBlockedImageCount: 0,
    readyImageCount: 0,
    hasClearableLocalResidue: false,
    lastPulledAt: null,
    privacyNoticeAcked: true,
    ...overrides
  }
}

describe('openSignOutDialog 重入守卫', () => {
  let harness: Harness | null = null

  beforeEach(() => {
    fetchAuthStateMock.mockReset()
    fetchSyncStatusMock.mockReset()
    fetchSubscriptionStatusMock.mockReset()
    fetchUserSettingsMock.mockReset()
    fetchExtensionCommandsMock.mockReset()
    fetchChromeBookmarkImportStatusMock.mockReset()
    fetchBehaviorHistoryImportStatusMock.mockReset()
    fetchLoginMigrationStatusMock.mockReset()
    fetchAiHostedQuotaMock.mockReset()
    authSignOutMock.mockReset()

    fetchSyncStatusMock.mockResolvedValue(okSyncStatus())
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: { isPro: true }
    })
    fetchLoginMigrationStatusMock.mockResolvedValue({
      ok: true,
      pending: false,
      excerptCount: 0,
      bookmarkCount: 0,
      recommendedAction: 'import'
    })
    fetchAiHostedQuotaMock.mockResolvedValue({ ok: false })
  })

  afterEach(() => {
    harness?.scope.stop()
    harness = null
  })

  it('opening 期间二次调用不重复 fetchAuthState', async () => {
    let resolveAuth!: (value: unknown) => void
    fetchAuthStateMock.mockReturnValue(
      new Promise(resolve => {
        resolveAuth = resolve
      })
    )

    harness = mountPage()
    harness.api.signedIn.value = true

    const first = harness.api.openSignOutDialog()
    expect(harness.api.openingSignOut.value).toBe(true)
    expect(fetchAuthStateMock).toHaveBeenCalledTimes(1)

    const second = harness.api.openSignOutDialog()
    expect(fetchAuthStateMock).toHaveBeenCalledTimes(1)

    resolveAuth(okAuthState())
    await Promise.all([first, second])

    expect(harness.api.openingSignOut.value).toBe(false)
    expect(fetchAuthStateMock).toHaveBeenCalledTimes(1)
    expect(harness.api.signOutDialogOpen.value).toBe(true)
  })
})

describe('关闭路径复位入口态', () => {
  let harness: Harness | null = null

  beforeEach(() => {
    fetchAuthStateMock.mockReset()
    fetchSyncStatusMock.mockReset()
    fetchSubscriptionStatusMock.mockReset()
    fetchLoginMigrationStatusMock.mockReset()
    fetchAiHostedQuotaMock.mockReset()
    authSignOutMock.mockReset()

    fetchSyncStatusMock.mockResolvedValue(okSyncStatus())
    fetchSubscriptionStatusMock.mockResolvedValue({
      ok: true,
      snapshot: { isPro: true }
    })
    fetchLoginMigrationStatusMock.mockResolvedValue({
      ok: true,
      pending: false,
      excerptCount: 0,
      bookmarkCount: 0,
      recommendedAction: 'import'
    })
    fetchAiHostedQuotaMock.mockResolvedValue({ ok: false })
  })

  afterEach(() => {
    harness?.scope.stop()
    harness = null
  })

  it('取数中取消（Esc/backdrop 等价 closeSignOutDialog）→ 入口 label/disabled 回初始', async () => {
    let resolveAuth!: (value: unknown) => void
    fetchAuthStateMock.mockReturnValue(
      new Promise(resolve => {
        resolveAuth = resolve
      })
    )

    harness = mountPage()
    harness.api.signedIn.value = true

    const opening = harness.api.openSignOutDialog()
    expect(harness.api.openingSignOut.value).toBe(true)
    expect(harness.api.signOutDialogOpen.value).toBe(true)

    harness.api.closeSignOutDialog()
    expect(harness.api.signOutDialogOpen.value).toBe(false)
    expect(harness.api.openingSignOut.value).toBe(false)
    expect(harness.api.signOutProgressLabel.value).toBe('')
    expect(harness.api.signingOut.value).toBe(false)

    resolveAuth(okAuthState())
    await opening

    // 关后取数完成不得复活 busy / 重开弹窗
    expect(harness.api.openingSignOut.value).toBe(false)
    expect(harness.api.signOutDialogOpen.value).toBe(false)
    expect(harness.api.signingOut.value).toBe(false)
    expect(harness.api.signOutDialogBusy.value).toBe(false)
  })

  it('取数已 settle 后取消 → 入口仍为初始态', async () => {
    fetchAuthStateMock.mockResolvedValue(okAuthState())

    harness = mountPage()
    harness.api.signedIn.value = true
    await harness.api.openSignOutDialog()

    expect(harness.api.openingSignOut.value).toBe(false)
    expect(harness.api.signOutDialogOpen.value).toBe(true)

    harness.api.closeSignOutDialog()
    expect(harness.api.signOutDialogOpen.value).toBe(false)
    expect(harness.api.openingSignOut.value).toBe(false)
    expect(harness.api.signOutProgressLabel.value).toBe('')
    expect(harness.api.signingOut.value).toBe(false)
  })
})

describe('退出弹窗三分支', () => {
  let harness: Harness | null = null

  beforeEach(() => {
    fetchAuthStateMock.mockReset()
    fetchSyncStatusMock.mockReset()
    fetchSubscriptionStatusMock.mockReset()
    fetchLoginMigrationStatusMock.mockReset()
    fetchAiHostedQuotaMock.mockReset()
    authSignOutMock.mockReset()
    runIncrementalMemorySyncMock.mockReset()
    setSyncEnabledMock.mockReset()
    assembleBackupMock.mockReset()
    downloadBackupMock.mockReset()
    assembleSignOutZipMock.mockReset()
    acquireSaveFilePickerHandleMock.mockReset()
    writeBytesToSaveFileHandleMock.mockReset()
    triggerBinaryDownloadMock.mockReset()

    fetchAuthStateMock.mockResolvedValue(okAuthState())
    fetchLoginMigrationStatusMock.mockResolvedValue({
      ok: true,
      pending: false,
      excerptCount: 0,
      bookmarkCount: 0,
      recommendedAction: 'import'
    })
    fetchAiHostedQuotaMock.mockResolvedValue({ ok: false })
    authSignOutMock.mockResolvedValue({
      ok: true,
      mode: 'clear_local',
      clearedCount: 1,
      syncedCount: 0,
      releasedToLocalCount: 0
    })
  })

  afterEach(() => {
    harness?.scope.stop()
    harness = null
  })

  it('全部已同步 → all_synced 分支；退出走 clear_local', async () => {
    fetchSyncStatusMock.mockResolvedValue(okSyncStatus({ pendingPushCount: 0 }))
    fetchSubscriptionStatusMock.mockResolvedValue({ ok: true, snapshot: { isPro: true } })

    harness = mountPage()
    harness.api.signedIn.value = true
    await harness.api.openSignOutDialog()

    expect(harness.api.signOutDialogBranch.value.kind).toBe('all_synced')
    await harness.api.confirmSignOutClear()
    expect(authSignOutMock).toHaveBeenCalledWith('clear_local')
    expect(harness.api.signedIn.value).toBe(false)
    expect(harness.api.accountEmail.value).toBe('')
  })

  it('有未同步且 Pro → unsynced_can_sync；同步失败不清空', async () => {
    fetchSyncStatusMock.mockResolvedValue(
      okSyncStatus({ pendingPushCount: 3, localSyncableCount: 5 })
    )
    fetchSubscriptionStatusMock.mockResolvedValue({ ok: true, snapshot: { isPro: true } })
    runIncrementalMemorySyncMock.mockResolvedValue({
      ok: false,
      errorCode: 'SYNC_INCREMENTAL_FAILED'
    })

    harness = mountPage()
    harness.api.signedIn.value = true
    await harness.api.openSignOutDialog()

    expect(harness.api.signOutDialogBranch.value).toEqual({
      kind: 'unsynced_can_sync',
      unsyncedCount: 3
    })

    await harness.api.runSignOutSyncThenClear()
    expect(authSignOutMock).not.toHaveBeenCalled()
    expect(harness.api.signedIn.value).toBe(true)
    expect(harness.api.signOutError.value).toBe('SYNC_INCREMENTAL_FAILED')
  })

  it('Free 有未同步 → unsynced_cannot_sync；无升级文案 key；导出失败不清空', async () => {
    fetchSyncStatusMock.mockResolvedValue(
      okSyncStatus({
        syncEnabled: false,
        pendingPushCount: 4,
        localSyncableCount: 4,
        localProfileSyncableCount: 0,
        bookmarkNoteCount: 0
      })
    )
    fetchSubscriptionStatusMock.mockResolvedValue({ ok: true, snapshot: { isPro: false } })
    acquireSaveFilePickerHandleMock.mockResolvedValue({
      kind: 'handle',
      handle: {
        createWritable: async () => ({ write: async () => undefined, close: async () => undefined })
      },
      mimeType: 'application/zip'
    })
    assembleSignOutZipMock.mockRejectedValue(new Error('export boom'))

    harness = mountPage()
    harness.api.signedIn.value = true
    await harness.api.openSignOutDialog()

    expect(harness.api.signOutDialogBranch.value).toEqual({
      kind: 'unsynced_cannot_sync',
      unsyncedCount: 4
    })
    // Free 分支不得露出定价/升级文案 key
    expect(JSON.stringify(harness.api.signOutDialogBranch.value)).not.toMatch(
      /pricing|upgrade|pro/i
    )

    await harness.api.runSignOutExportThenClear()
    expect(acquireSaveFilePickerHandleMock).toHaveBeenCalled()
    expect(authSignOutMock).not.toHaveBeenCalled()
    expect(harness.api.signedIn.value).toBe(true)
    expect(harness.api.signOutError.value).toBe('settings_sign_out_export_failed')
  })

  it('仅 localProfile 书签附注 → 导出分支；同步路径不会被当成主按钮', async () => {
    fetchSyncStatusMock.mockResolvedValue(
      okSyncStatus({
        pendingPushCount: 0,
        localSyncableCount: 2,
        localProfileBookmarkNoteCount: 3
      })
    )
    fetchSubscriptionStatusMock.mockResolvedValue({ ok: true, snapshot: { isPro: true } })

    harness = mountPage()
    harness.api.signedIn.value = true
    await harness.api.openSignOutDialog()

    expect(harness.api.signOutDialogBranch.value).toEqual({
      kind: 'unsynced_cannot_sync',
      unsyncedCount: 3
    })
  })

  it('Pro 账号附注已同步（pending 0）→ all_synced，不因存在计数触发导出', async () => {
    fetchSyncStatusMock.mockResolvedValue(
      okSyncStatus({
        pendingPushCount: 0,
        localSyncableCount: 2,
        bookmarkNoteCount: 3,
        localOnlyPreferenceCount: 1,
        pendingBookmarkNoteCount: 0,
        pendingPreferenceCount: 0
      })
    )
    fetchSubscriptionStatusMock.mockResolvedValue({ ok: true, snapshot: { isPro: true } })

    harness = mountPage()
    harness.api.signedIn.value = true
    await harness.api.openSignOutDialog()

    expect(harness.api.signOutDialogBranch.value).toEqual({
      kind: 'all_synced',
      localSyncableCount: 2
    })
  })

  it('asset pending 且 Pro → unsynced_can_sync', async () => {
    fetchSyncStatusMock.mockResolvedValue(
      okSyncStatus({
        pendingPreferenceCount: 1,
        pendingBookmarkNoteCount: 2
      })
    )
    fetchSubscriptionStatusMock.mockResolvedValue({ ok: true, snapshot: { isPro: true } })

    harness = mountPage()
    harness.api.signedIn.value = true
    await harness.api.openSignOutDialog()

    expect(harness.api.signOutDialogBranch.value).toEqual({
      kind: 'unsynced_can_sync',
      unsyncedCount: 3
    })
  })

  it('asset pending 且 Free → 导出分支', async () => {
    fetchSyncStatusMock.mockResolvedValue(
      okSyncStatus({
        pendingBookmarkNoteCount: 2
      })
    )
    fetchSubscriptionStatusMock.mockResolvedValue({ ok: true, snapshot: { isPro: false } })

    harness = mountPage()
    harness.api.signedIn.value = true
    await harness.api.openSignOutDialog()

    expect(harness.api.signOutDialogBranch.value).toEqual({
      kind: 'unsynced_cannot_sync',
      unsyncedCount: 2
    })
  })

  it('缺 pending 字段 → status_unknown（不得填 0 当已同步）', async () => {
    fetchSyncStatusMock.mockResolvedValue({
      ok: true,
      syncEnabled: true,
      localCount: 2,
      accountOwnerCount: 2,
      localProfileOwnerCount: 0,
      remoteCount: 2,
      pendingPushCount: 0,
      localSyncableCount: 2,
      localProfileSyncableCount: 0,
      readyImageCount: 0,
      hasClearableLocalResidue: false,
      privacyNoticeAcked: true
      // 故意缺 pendingPreferenceCount 等新字段
    })
    fetchSubscriptionStatusMock.mockResolvedValue({ ok: true, snapshot: { isPro: true } })

    harness = mountPage()
    harness.api.signedIn.value = true
    await harness.api.openSignOutDialog()

    expect(harness.api.signOutDialogBranch.value.kind).toBe('status_unknown')
  })

  it('localProfile 有摘录且账号 pending=0 → 不进 all_synced', async () => {
    fetchSyncStatusMock.mockResolvedValue(
      okSyncStatus({
        pendingPushCount: 0,
        localSyncableCount: 2,
        localProfileSyncableCount: 2
      })
    )
    fetchSubscriptionStatusMock.mockResolvedValue({ ok: true, snapshot: { isPro: true } })

    harness = mountPage()
    harness.api.signedIn.value = true
    await harness.api.openSignOutDialog()

    expect(harness.api.signOutDialogBranch.value.kind).toBe('unsynced_cannot_sync')
  })

  it('导出保存取消不清空', async () => {
    fetchSyncStatusMock.mockResolvedValue(
      okSyncStatus({ pendingPushCount: 1, localProfileSyncableCount: 0 })
    )
    fetchSubscriptionStatusMock.mockResolvedValue({ ok: true, snapshot: { isPro: false } })
    acquireSaveFilePickerHandleMock.mockResolvedValue({ kind: 'cancelled' })

    harness = mountPage()
    harness.api.signedIn.value = true
    await harness.api.openSignOutDialog()
    await harness.api.runSignOutExportThenClear()

    expect(assembleSignOutZipMock).not.toHaveBeenCalled()
    expect(authSignOutMock).not.toHaveBeenCalled()
    expect(harness.api.signOutError.value).toBe('settings_sign_out_export_cancelled')
  })

  it('先取 handle 再组装；写入成功后清空', async () => {
    const callOrder: string[] = []
    fetchSyncStatusMock.mockResolvedValue(
      okSyncStatus({ pendingPushCount: 1, localProfileSyncableCount: 0 })
    )
    fetchSubscriptionStatusMock.mockResolvedValue({ ok: true, snapshot: { isPro: false } })
    acquireSaveFilePickerHandleMock.mockImplementation(async () => {
      callOrder.push('acquire')
      return {
        kind: 'handle',
        handle: {
          createWritable: async () => ({
            write: async () => undefined,
            close: async () => undefined
          })
        },
        mimeType: 'application/zip'
      }
    })
    assembleSignOutZipMock.mockImplementation(async () => {
      callOrder.push('assemble')
      return {
        zipBytes: new Uint8Array([1, 2, 3]),
        filename: 'yiveno-sign-out-preservation.zip',
        manifest: { assetCount: 0 }
      }
    })
    writeBytesToSaveFileHandleMock.mockImplementation(async () => {
      callOrder.push('write')
      return { kind: 'saved_via_picker' }
    })

    harness = mountPage()
    harness.api.signedIn.value = true
    await harness.api.openSignOutDialog()
    await harness.api.runSignOutExportThenClear()

    expect(callOrder).toEqual(['acquire', 'assemble', 'write'])
    expect(authSignOutMock).toHaveBeenCalledWith('clear_local')
  })

  it('同步后复查计数非零不清空', async () => {
    fetchSyncStatusMock
      .mockResolvedValueOnce(okSyncStatus({ pendingPushCount: 2 }))
      .mockResolvedValueOnce(okSyncStatus({ pendingPushCount: 1 }))
    fetchSubscriptionStatusMock.mockResolvedValue({ ok: true, snapshot: { isPro: true } })
    runIncrementalMemorySyncMock.mockResolvedValue({ ok: true })

    harness = mountPage()
    harness.api.signedIn.value = true
    await harness.api.openSignOutDialog()
    await harness.api.runSignOutSyncThenClear()

    expect(authSignOutMock).not.toHaveBeenCalled()
    expect(harness.api.signedIn.value).toBe(true)
    expect(harness.api.signOutError.value).toBe('settings_sign_out_sync_failed')
  })

  it('仅 localProfile 亲写偏好非零 → 导出分支', async () => {
    fetchSyncStatusMock.mockResolvedValue(
      okSyncStatus({
        pendingPushCount: 0,
        localSyncableCount: 0,
        localProfilePreferenceCount: 1
      })
    )
    fetchSubscriptionStatusMock.mockResolvedValue({ ok: true, snapshot: { isPro: true } })

    harness = mountPage()
    harness.api.signedIn.value = true
    await harness.api.openSignOutDialog()

    expect(harness.api.signOutDialogBranch.value).toEqual({
      kind: 'unsynced_cannot_sync',
      unsyncedCount: 1
    })
  })

  it('无法云保全的账号图非零 → 导出分支', async () => {
    fetchSyncStatusMock.mockResolvedValue(
      okSyncStatus({
        pendingPushCount: 0,
        localSyncableCount: 0,
        unpreservableImageCount: 2,
        readyImageCount: 2
      })
    )
    fetchSubscriptionStatusMock.mockResolvedValue({ ok: true, snapshot: { isPro: true } })

    harness = mountPage()
    harness.api.signedIn.value = true
    await harness.api.openSignOutDialog()

    expect(harness.api.signOutDialogBranch.value).toEqual({
      kind: 'unsynced_cannot_sync',
      unsyncedCount: 2
    })
  })

  it('同步后复查 asset pending 非零不清空', async () => {
    fetchSyncStatusMock
      .mockResolvedValueOnce(okSyncStatus({ pendingPushCount: 1 }))
      .mockResolvedValueOnce(
        okSyncStatus({
          pendingPushCount: 0,
          pendingPreferenceCount: 1,
          readyImageCount: 0
        })
      )
    fetchSubscriptionStatusMock.mockResolvedValue({ ok: true, snapshot: { isPro: true } })
    runIncrementalMemorySyncMock.mockResolvedValue({ ok: true })

    harness = mountPage()
    harness.api.signedIn.value = true
    await harness.api.openSignOutDialog()
    await harness.api.runSignOutSyncThenClear()

    expect(runIncrementalMemorySyncMock).toHaveBeenCalledWith({ flushMediaUploadForSignOut: true })
    expect(authSignOutMock).not.toHaveBeenCalled()
    expect(harness.api.signOutError.value).toBe('settings_sign_out_sync_failed')
  })

  it('订阅未知不露 cannot_sync', async () => {
    fetchSyncStatusMock.mockResolvedValue(okSyncStatus({ pendingPushCount: 2 }))
    fetchSubscriptionStatusMock.mockResolvedValue({ ok: false, errorCode: 'SUBSCRIPTION_FAILED' })

    harness = mountPage()
    harness.api.signedIn.value = true
    await harness.api.openSignOutDialog()

    expect(harness.api.signOutDialogBranch.value.kind).toBe('status_unknown')
  })

  it('状态取不到 → status_unknown，不按已同步', async () => {
    fetchSyncStatusMock.mockResolvedValue({ ok: false, errorCode: 'SYNC_STATUS_FAILED' })
    fetchSubscriptionStatusMock.mockResolvedValue({ ok: true, snapshot: { isPro: true } })

    harness = mountPage()
    harness.api.signedIn.value = true
    await harness.api.openSignOutDialog()

    expect(harness.api.signOutDialogBranch.value.kind).toBe('status_unknown')
  })

  it('试用未登录无退出入口：openSignOutDialog 直接 return', async () => {
    harness = mountPage()
    harness.api.signedIn.value = false
    await harness.api.openSignOutDialog()
    expect(harness.api.signOutDialogOpen.value).toBe(false)
    expect(authSignOutMock).not.toHaveBeenCalled()
  })

  it('仍然退出直接 clear_local', async () => {
    fetchSyncStatusMock.mockResolvedValue(okSyncStatus({ pendingPushCount: 2 }))
    fetchSubscriptionStatusMock.mockResolvedValue({ ok: true, snapshot: { isPro: true } })

    harness = mountPage()
    harness.api.signedIn.value = true
    await harness.api.openSignOutDialog()
    await harness.api.confirmSignOutAnyway()

    expect(authSignOutMock).toHaveBeenCalledWith('clear_local')
  })

  it('busy 单点：仍然退出仅 anyway 动作换文案；失败回 idle 复位', async () => {
    fetchSyncStatusMock.mockResolvedValue(
      okSyncStatus({ pendingPushCount: 2, localProfileSyncableCount: 0 })
    )
    fetchSubscriptionStatusMock.mockResolvedValue({ ok: true, snapshot: { isPro: false } })
    let resolveSignOut!: (value: unknown) => void
    authSignOutMock.mockReturnValue(
      new Promise(resolve => {
        resolveSignOut = resolve
      })
    )

    harness = mountPage()
    harness.api.signedIn.value = true
    await harness.api.openSignOutDialog()
    expect(harness.api.signOutDialogBranch.value.kind).toBe('unsynced_cannot_sync')

    const pending = harness.api.confirmSignOutAnyway()
    expect(harness.api.signOutBusyAction.value).toBe('anyway')
    expect(harness.api.signingOut.value).toBe(true)
    expect(harness.api.signOutProgressLabel.value).toBe('settings_account_signing_out')
    // 进度文案只服务触发钮；导出/同步旗标不得并行冒充 busy 源
    expect(harness.api.exportWorking.value).toBe(false)
    expect(harness.api.signOutDialogBusy.value).toBe(false)

    resolveSignOut({
      ok: false,
      errorCode: 'AUTH_SIGN_OUT_FAILED'
    })
    await pending

    expect(harness.api.signOutBusyAction.value).toBe(null)
    expect(harness.api.signingOut.value).toBe(false)
    expect(harness.api.signOutProgressLabel.value).toBe('')
    expect(harness.api.signedIn.value).toBe(true)
  })

  it('busy 单点：同步后退出仅 sync 动作；同步阶段文案为同步中', async () => {
    fetchSyncStatusMock.mockResolvedValue(okSyncStatus({ pendingPushCount: 2 }))
    fetchSubscriptionStatusMock.mockResolvedValue({ ok: true, snapshot: { isPro: true } })
    let resolveSync!: (value: unknown) => void
    runIncrementalMemorySyncMock.mockReturnValue(
      new Promise(resolve => {
        resolveSync = resolve
      })
    )

    harness = mountPage()
    harness.api.signedIn.value = true
    harness.api.syncEnabled.value = true
    await harness.api.openSignOutDialog()

    const pending = harness.api.runSignOutSyncThenClear()
    expect(harness.api.signOutBusyAction.value).toBe('sync')
    expect(harness.api.signOutDialogBusy.value).toBe(true)
    expect(harness.api.signingOut.value).toBe(false)
    expect(harness.api.signOutProgressLabel.value).toBe('settings_sign_out_syncing')

    resolveSync({ ok: false, errorCode: 'SYNC_INCREMENTAL_FAILED' })
    await pending

    expect(harness.api.signOutBusyAction.value).toBe(null)
    expect(harness.api.signOutDialogBusy.value).toBe(false)
    expect(harness.api.signOutProgressLabel.value).toBe('')
  })

  it('busy 单点：导出后退出仅 export 动作；导出阶段文案为导出中', async () => {
    fetchSyncStatusMock.mockResolvedValue(
      okSyncStatus({ pendingPushCount: 1, localProfileSyncableCount: 0 })
    )
    fetchSubscriptionStatusMock.mockResolvedValue({ ok: true, snapshot: { isPro: false } })
    let resolveAcquire!: (value: unknown) => void
    acquireSaveFilePickerHandleMock.mockReturnValue(
      new Promise(resolve => {
        resolveAcquire = resolve
      })
    )

    harness = mountPage()
    harness.api.signedIn.value = true
    await harness.api.openSignOutDialog()

    const pending = harness.api.runSignOutExportThenClear()
    expect(harness.api.signOutBusyAction.value).toBe('export')
    expect(harness.api.exportWorking.value).toBe(true)
    expect(harness.api.signingOut.value).toBe(false)
    expect(harness.api.signOutProgressLabel.value).toBe('settings_sign_out_exporting')

    resolveAcquire({ kind: 'cancelled' })
    await pending

    expect(harness.api.signOutBusyAction.value).toBe(null)
    expect(harness.api.exportWorking.value).toBe(false)
    expect(harness.api.signOutProgressLabel.value).toBe('')
  })

  it('busy 单点：全同步退出仅 clear 动作', async () => {
    fetchSyncStatusMock.mockResolvedValue(okSyncStatus({ pendingPushCount: 0 }))
    fetchSubscriptionStatusMock.mockResolvedValue({ ok: true, snapshot: { isPro: true } })
    let resolveSignOut!: (value: unknown) => void
    authSignOutMock.mockReturnValue(
      new Promise(resolve => {
        resolveSignOut = resolve
      })
    )

    harness = mountPage()
    harness.api.signedIn.value = true
    await harness.api.openSignOutDialog()
    expect(harness.api.signOutDialogBranch.value.kind).toBe('all_synced')

    const pending = harness.api.confirmSignOutClear()
    expect(harness.api.signOutBusyAction.value).toBe('clear')
    expect(harness.api.signOutProgressLabel.value).toBe('settings_account_signing_out')

    resolveSignOut({
      ok: true,
      mode: 'clear_local',
      clearedCount: 1,
      syncedCount: 0,
      releasedToLocalCount: 0
    })
    await pending

    expect(harness.api.signOutBusyAction.value).toBe(null)
    expect(harness.api.signOutProgressLabel.value).toBe('')
  })
})
