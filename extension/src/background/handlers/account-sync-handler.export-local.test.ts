import { beforeEach, describe, expect, it, vi } from 'vitest'

const { assembleBackupMock } = vi.hoisted(() => ({
  assembleBackupMock: vi.fn()
}))

vi.mock('@/application/capture/assemble-local-memory-export', () => ({
  assembleCurrentOwnerLocalMemoryBackup: (...args: unknown[]) => assembleBackupMock(...args)
}))

import { handleExportLocalMemory } from '@/background/handlers/account-sync-handler'

const LOCAL_PROFILE_ID = '11111111-1111-4111-8111-111111111111'
const SAMPLE_ITEM = { id: 'item-1', ownerId: LOCAL_PROFILE_ID }
const SAMPLE_NOTE = {
  id: [LOCAL_PROFILE_ID, 'item-1', '0'].join('\u0000'),
  ownerId: LOCAL_PROFILE_ID,
  sourceMemoryItemId: 'item-1'
}
const SAMPLE_META = {
  ownerId: LOCAL_PROFILE_ID,
  schemaVersion: 1,
  dirty: false
}

describe('handleExportLocalMemory', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    assembleBackupMock.mockResolvedValue({
      ownerId: LOCAL_PROFILE_ID,
      items: [SAMPLE_ITEM],
      memoryNotes: [SAMPLE_NOTE],
      memoryNotesMeta: SAMPLE_META,
      preferences: [],
      bookmarkNoteAnnotations: [{ id: 'note-ann', note: 'n' }],
      noteEntries: [],
      portraitFacts: [],
      portraitTombstones: []
    })
  })

  it('复用 assemble：成功返回含 bookmarkNoteAnnotations', async () => {
    const response = await handleExportLocalMemory()
    expect(response.ok).toBe(true)
    if (!response.ok) return
    expect(response.ownerId).toBe(LOCAL_PROFILE_ID)
    expect(response.memoryNotes).toEqual([SAMPLE_NOTE])
    expect(response.memoryNotesMeta).toEqual(SAMPLE_META)
    expect(response.bookmarkNoteAnnotations).toEqual([{ id: 'note-ann', note: 'n' }])
    expect(response.noteEntries).toEqual([])
    expect(assembleBackupMock).toHaveBeenCalledOnce()
  })

  it('assemble 失败 → LOCAL_EXPORT_FAILED', async () => {
    assembleBackupMock.mockRejectedValue(new Error('export boom'))
    const response = await handleExportLocalMemory()
    expect(response).toEqual({
      ok: false,
      errorCode: 'LOCAL_EXPORT_FAILED',
      error: 'export boom'
    })
  })

  it('空库 → 空数组 + meta null + 空 annotations', async () => {
    assembleBackupMock.mockResolvedValue({
      ownerId: LOCAL_PROFILE_ID,
      items: [],
      memoryNotes: [],
      memoryNotesMeta: null,
      preferences: [],
      bookmarkNoteAnnotations: [],
      noteEntries: [],
      portraitFacts: [],
      portraitTombstones: []
    })
    const response = await handleExportLocalMemory()
    expect(response).toEqual({
      ok: true,
      ownerId: LOCAL_PROFILE_ID,
      items: [],
      memoryNotes: [],
      memoryNotesMeta: null,
      preferences: [],
      bookmarkNoteAnnotations: [],
      noteEntries: [],
      portraitFacts: [],
      portraitTombstones: []
    })
  })
})
