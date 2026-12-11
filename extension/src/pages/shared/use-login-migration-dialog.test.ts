/**
 * LoginMigration：分动作 action 与 loading 同步置位/清除。
 */
import { effectScope, type EffectScope } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const resolveLoginMigrationMock = vi.hoisted(() => vi.fn())
const fetchLoginMigrationStatusMock = vi.hoisted(() => vi.fn())
const showToastSuccessMock = vi.hoisted(() => vi.fn())
const downloadLocalMemoryBackupMock = vi.hoisted(() => vi.fn())
const assembleLoginMigrationLocalMemoryBackupMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/messaging/background-client', () => ({
  resolveLoginMigration: (...args: unknown[]) => resolveLoginMigrationMock(...args),
  fetchLoginMigrationStatus: (...args: unknown[]) => fetchLoginMigrationStatusMock(...args)
}))

vi.mock('@/application/capture/assemble-local-memory-export', () => ({
  assembleLoginMigrationLocalMemoryBackup: (...args: unknown[]) =>
    assembleLoginMigrationLocalMemoryBackupMock(...args)
}))

vi.mock('@/infrastructure/browser/download-local-memory-envelope', () => ({
  downloadLocalMemoryBackup: (...args: unknown[]) => downloadLocalMemoryBackupMock(...args),
  localMemoryBackupFilename: () => 'yiveno-residual-backup-2026-12-05.json'
}))

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string) => key
}))

vi.mock('@/infrastructure/i18n/background-error', () => ({
  tAccountSyncError: (code: string) => code
}))

vi.mock('@/infrastructure/ui/use-app-toast', () => ({
  useAppToast: () => ({
    success: showToastSuccessMock,
    error: vi.fn()
  })
}))

import { useLoginMigrationDialog } from '@/pages/shared/use-login-migration-dialog'

type Harness = {
  api: ReturnType<typeof useLoginMigrationDialog>
  scope: EffectScope
}

function mountDialog(): Harness {
  const scope = effectScope()
  const api = scope.run(() => useLoginMigrationDialog())!
  return { api, scope }
}

describe('useLoginMigrationDialog action 置位', () => {
  let harness: Harness | null = null

  beforeEach(() => {
    resolveLoginMigrationMock.mockReset()
    fetchLoginMigrationStatusMock.mockReset()
    showToastSuccessMock.mockReset()
    downloadLocalMemoryBackupMock.mockReset()
  })

  afterEach(() => {
    harness?.scope.stop()
    harness = null
  })

  it('import 进行中 action=import，结束后清 null', async () => {
    let resolveImport!: (value: unknown) => void
    resolveLoginMigrationMock.mockReturnValue(
      new Promise(resolve => {
        resolveImport = resolve
      })
    )
    harness = mountDialog()

    const pending = harness.api.runLoginMigrationImport()
    expect(harness.api.loginMigrationLoading.value).toBe(true)
    expect(harness.api.loginMigrationAction.value).toBe('import')

    resolveImport({
      ok: true,
      action: 'import',
      importedExcerpts: 1,
      remappedLocalBookmarks: 0
    })
    await pending

    expect(harness.api.loginMigrationLoading.value).toBe(false)
    expect(harness.api.loginMigrationAction.value).toBeNull()
  })

  it('export 进行中 action=export，结束后清 null', async () => {
    let resolveExport!: (value: unknown) => void
    assembleLoginMigrationLocalMemoryBackupMock.mockReturnValue(
      new Promise(resolve => {
        resolveExport = resolve
      })
    )
    harness = mountDialog()

    const pending = harness.api.runLoginMigrationExport()
    expect(harness.api.loginMigrationAction.value).toBe('export')

    resolveExport({
      ownerId: 'owner-1',
      items: [{ id: '1' }],
      memoryNotes: [],
      memoryNotesMeta: null,
      sourceOwnerIds: ['owner-1'],
      preferences: [{ id: 'p1' }],
      portraitFacts: [{ id: 'f1' }],
      portraitTombstones: []
    })
    await pending

    expect(harness.api.loginMigrationAction.value).toBeNull()
    expect(resolveLoginMigrationMock).not.toHaveBeenCalled()
    expect(downloadLocalMemoryBackupMock).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerId: 'owner-1',
        items: [{ id: '1' }],
        memoryNotes: [],
        memoryNotesMeta: null,
        sourceOwnerIds: ['owner-1'],
        preferences: [{ id: 'p1' }],
        portraitFacts: [{ id: 'f1' }],
        portraitTombstones: []
      })
    )
  })

  it('delete 进行中 action=delete，结束后清 null', async () => {
    let resolveDelete!: (value: unknown) => void
    resolveLoginMigrationMock.mockReturnValue(
      new Promise(resolve => {
        resolveDelete = resolve
      })
    )
    harness = mountDialog()

    const pending = harness.api.runLoginMigrationDelete()
    expect(harness.api.loginMigrationAction.value).toBe('delete')

    resolveDelete({
      ok: true,
      action: 'delete',
      deletedCount: 2
    })
    await pending

    expect(harness.api.loginMigrationAction.value).toBeNull()
  })

  it('pending 恒 open，recommendedAction 透传', async () => {
    fetchLoginMigrationStatusMock.mockResolvedValue({
      ok: true,
      pending: true,
      excerptCount: 2,
      bookmarkCount: 1,
      sourceOwnerIds: ['local'],
      recommendedAction: 'export'
    })
    harness = mountDialog()

    await harness.api.refreshLoginMigrationGate()

    expect(harness.api.loginMigrationOpen.value).toBe(true)
    expect(harness.api.loginMigrationExcerptCount.value).toBe(2)
    expect(harness.api.loginMigrationBookmarkCount.value).toBe(1)
    expect(harness.api.loginMigrationRecommendedAction.value).toBe('export')
  })
})
