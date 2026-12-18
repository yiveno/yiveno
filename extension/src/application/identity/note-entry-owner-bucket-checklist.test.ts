/**
 * 枚举 checklist：owner 桶消费点须覆盖 note_entries（ADR-034）。
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const root = resolve(import.meta.dirname, '../../..')

function readSrc(rel: string): string {
  return readFileSync(resolve(root, 'src', rel), 'utf8')
}

describe('note_entries owner 桶枚举 checklist', () => {
  it('remap / purge / orphan / export / import / 退登均引用 noteEntryRepository', () => {
    const remap = readSrc('application/identity/owner-bucket-migration-service.ts')
    const purge = readSrc('application/identity/purge-owner-local-data.ts')
    const orphan = readSrc('application/identity/orphan-owner-buckets.ts')
    const exportLocal = readSrc('application/capture/assemble-local-memory-export.ts')
    const exportSignOut = readSrc('application/capture/assemble-sign-out-preservation-export.ts')
    const importLocal = readSrc('application/capture/import-local-memory-service.ts')
    const loginMig = readSrc('application/identity/login-migration.ts')
    const clearVault = readSrc('application/identity/clear-account-vault-on-sign-out.ts')

    expect(remap).toMatch(/noteEntryRepository\.remapOwnerId/)
    expect(remap).toMatch(/remappedNoteEntries/)
    expect(purge).toMatch(/noteEntryRepository\.clearByOwner/)
    expect(orphan).toMatch(/noteEntryRepository\.listDistinctOwnerIds/)
    expect(exportLocal).toMatch(/noteEntryRepository\.listByOwner/)
    expect(exportSignOut).toMatch(/noteEntryRepository\.listByOwner/)
    expect(importLocal).toMatch(/noteEntryRepository\.(put|getById)/)
    expect(loginMig).toMatch(/noteEntries/)
    expect(loginMig).toMatch(/noteEntryRepository\.listByOwner/)
    expect(clearVault).toMatch(/hardDeleteNoteEntryTombstones|hardDeleteTombstonesByOwner/)
  })
})
