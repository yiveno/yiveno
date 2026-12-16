/**
 * 枚举 checklist：owner 桶消费点须覆盖 bookmark_note_annotations。
 * 漏登记时本测红（批 C Stage 4）。
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const root = resolve(import.meta.dirname, '../../..')

function readSrc(rel: string): string {
  return readFileSync(resolve(root, 'src', rel), 'utf8')
}

describe('bookmark_note_annotations owner 桶枚举 checklist', () => {
  it('remap / purge / orphan / export / import / 退登均引用 annotation repository', () => {
    const remap = readSrc('application/identity/owner-bucket-migration-service.ts')
    const purge = readSrc('application/identity/purge-owner-local-data.ts')
    const orphan = readSrc('application/identity/orphan-owner-buckets.ts')
    const exportLocal = readSrc('application/capture/assemble-local-memory-export.ts')
    const exportSignOut = readSrc('application/capture/assemble-sign-out-preservation-export.ts')
    const importLocal = readSrc('application/capture/import-local-memory-service.ts')
    const loginMig = readSrc('application/identity/login-migration.ts')
    const clearVault = readSrc('application/identity/clear-account-vault-on-sign-out.ts')
    const legacyExport = readSrc('background/handlers/account-vault-handlers.ts')

    expect(remap).toMatch(/bookmarkNoteAnnotationRepository\.remapOwnerId/)
    expect(remap).toMatch(/remappedBookmarkNoteAnnotations/)
    expect(purge).toMatch(/bookmarkNoteAnnotationRepository\.clearByOwner/)
    expect(orphan).toMatch(/bookmarkNoteAnnotationRepository\.listDistinctOwnerIds/)
    expect(exportLocal).toMatch(/bookmarkNoteAnnotationRepository\.listByOwner/)
    expect(exportSignOut).toMatch(/bookmarkNoteAnnotationRepository\.listByOwner/)
    expect(importLocal).toMatch(/bookmarkNoteAnnotationRepository\.(put|getByUrlKey)/)
    expect(loginMig).toMatch(/bookmarkNoteAnnotations/)
    expect(loginMig).toMatch(/bookmarkNoteAnnotationRepository\.listByOwner/)
    expect(clearVault).toMatch(/hardDeleteTombstonesByOwner|hardDeleteBookmarkNoteTombstones/)
    expect(legacyExport).toMatch(/assembleCurrentOwnerLocalMemoryBackup/)
    expect(legacyExport).toMatch(/bookmarkNoteAnnotations/)
  })
})
