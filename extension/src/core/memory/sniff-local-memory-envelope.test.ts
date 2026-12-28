import { describe, expect, it } from 'vitest'

import {
  isLocalMemoryBackupContentTooLarge,
  LOCAL_MEMORY_BACKUP_CONTENT_MAX_CHARS,
  looksLikeLocalMemoryBackup
} from '@/core/memory/sniff-local-memory-envelope'

describe('looksLikeLocalMemoryBackup', () => {
  it('命中：ownerId + items', () => {
    expect(
      looksLikeLocalMemoryBackup({
        ownerId: '11111111-1111-4111-8111-111111111111',
        items: [],
        formatVersion: 2
      })
    ).toBe(true)
  })

  it('不命中：普通条目数组 / 仅 items / 空 ownerId', () => {
    expect(looksLikeLocalMemoryBackup([{ text: 'a' }])).toBe(false)
    expect(looksLikeLocalMemoryBackup({ items: [{ text: 'a' }] })).toBe(false)
    expect(looksLikeLocalMemoryBackup({ ownerId: '  ', items: [] })).toBe(false)
    expect(looksLikeLocalMemoryBackup({ ownerId: 'x' })).toBe(false)
    expect(looksLikeLocalMemoryBackup(null)).toBe(false)
  })
})

describe('isLocalMemoryBackupContentTooLarge', () => {
  it('与 Settings messaging 上限对齐', () => {
    expect(
      isLocalMemoryBackupContentTooLarge('x'.repeat(LOCAL_MEMORY_BACKUP_CONTENT_MAX_CHARS))
    ).toBe(false)
    expect(
      isLocalMemoryBackupContentTooLarge('x'.repeat(LOCAL_MEMORY_BACKUP_CONTENT_MAX_CHARS + 1))
    ).toBe(true)
  })
})
