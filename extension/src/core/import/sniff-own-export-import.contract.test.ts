/**
 * Vault 导入识别自家导出包：嗅探命中 / 普通 JSON 不回归 / 损坏明示。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { parseImportFile } from '@/core/import/sniff-and-parse'
import { LOCAL_MEMORY_BACKUP_FORMAT_VERSION } from '@/core/memory/parse-local-memory-export'
import { looksLikeLocalMemoryBackup } from '@/core/memory/sniff-local-memory-envelope'

const sniffSrc = readFileSync(
  resolve(import.meta.dirname, '../memory/sniff-local-memory-envelope.ts'),
  'utf8'
)
const parseSrc = readFileSync(resolve(import.meta.dirname, 'sniff-and-parse.ts'), 'utf8')

function encoder(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

describe('自家 Backup 导入嗅探契约', () => {
  it('预览按库内现状分新增/已有（与 md 同口径）；同包二次导入停封箱不落库', async () => {
    const previewSrc = readFileSync(
      resolve(import.meta.dirname, '../../application/import/preview-local-memory-envelope.ts'),
      'utf8'
    )
    const modalSrc = readFileSync(
      resolve(import.meta.dirname, '../../pages/vault/ImportHighlightsModal.vue'),
      'utf8'
    )
    const flowSrc = readFileSync(
      resolve(import.meta.dirname, '../../pages/vault/use-import-highlights.ts'),
      'utf8'
    )
    expect(previewSrc).toContain('includeDeleted: false')
    expect(previewSrc).toContain('localById.has(fileItem.id)')
    expect(previewSrc).not.toContain('local.updatedAt > fileItem.updatedAt')
    // 封箱全已有：底栏只留上架/失败双色，无「库内已有…无新增」尾巴
    expect(modalSrc).not.toContain('import_unbox_confirm_disabled_all_existing')
    expect(modalSrc).not.toContain('confirmDisabledReason')
    expect(flowSrc).toContain('canConfirmImportPreview(preview.value)')
    expect(flowSrc).toContain('async function confirmImport()')
    expect(flowSrc).toContain('await runCommit()')
  })

  it('判定字段：ownerId + items；常量对齐 Settings messaging', () => {
    expect(sniffSrc).toContain('ownerId')
    expect(sniffSrc).toContain('items')
    expect(sniffSrc).toContain('LOCAL_MEMORY_BACKUP_CONTENT_MAX_CHARS = 50_000_000')
    expect(parseSrc).toContain('looksLikeLocalMemoryBackup')
    expect(parseSrc).toContain('tryParseLocalMemoryBackupFile')
    expect(looksLikeLocalMemoryBackup({ ownerId: 'x', items: [] })).toBe(true)
    expect(looksLikeLocalMemoryBackup({ items: [{ text: 'a' }] })).toBe(false)
  })

  it('导出包命中 → local_memory_backup；普通 json 数组不回归', async () => {
    const backup = JSON.stringify({
      formatVersion: LOCAL_MEMORY_BACKUP_FORMAT_VERSION,
      ownerId: '11111111-1111-4111-8111-111111111111',
      items: [
        {
          id: '22222222-2222-4222-8222-222222222222',
          ownerId: '11111111-1111-4111-8111-111111111111',
          sourceLocalProfileId: '33333333-3333-4333-8333-333333333333',
          type: 'text_excerpt',
          payload: {
            selectedText: 'hello backup',
            title: 't',
            sourceUrl: 'https://example.com'
          },
          clues: {},
          createdAt: '2024-01-01T00:00:00.000Z',
          updatedAt: '2024-01-01T00:00:00.000Z'
        }
      ],
      memoryNotes: []
    })
    const backupResult = await parseImportFile({
      fileName: 'yiveno-memory-export.json',
      bytes: encoder(backup)
    })
    expect(backupResult.kind).toBe('local_memory_backup')
    expect(backupResult.backupContent).toContain('hello backup')
    expect(backupResult.candidates).toEqual([])

    const plain = JSON.stringify([{ text: 'plain-line', title: 'a' }])
    const plainResult = await parseImportFile({
      fileName: 'notes.json',
      bytes: encoder(plain)
    })
    expect(plainResult.kind).toBe('candidates')
    expect(plainResult.candidates.length).toBeGreaterThan(0)
  })

  it('像导出包但版本不支持 / 损坏 → error 明示，非误导性 0 条候选', async () => {
    const unsupported = JSON.stringify({
      formatVersion: 99,
      ownerId: '11111111-1111-4111-8111-111111111111',
      items: []
    })
    const unsupportedResult = await parseImportFile({
      fileName: 'future.json',
      bytes: encoder(unsupported)
    })
    expect(unsupportedResult.kind).toBe('local_memory_backup_error')
    expect(unsupportedResult.backupErrorCode).toBe('LOCAL_IMPORT_UNSUPPORTED_VERSION')
    expect(unsupportedResult.candidates).toEqual([])

    const corrupt = JSON.stringify({
      ownerId: '11111111-1111-4111-8111-111111111111',
      items: 'not-an-array'
    })
    // items 非数组 → 不命中 backup 形状
    expect(looksLikeLocalMemoryBackup(JSON.parse(corrupt))).toBe(false)

    const corruptShape = JSON.stringify({
      formatVersion: 1,
      ownerId: '11111111-1111-4111-8111-111111111111',
      items: [{ not: 'a memory item' }],
      memoryNotesMeta: 'bad'
    })
    const corruptResult = await parseImportFile({
      fileName: 'bad.json',
      bytes: encoder(corruptShape)
    })
    expect(corruptResult.kind).toBe('local_memory_backup_error')
    expect(corruptResult.backupErrorCode).toBe('LOCAL_IMPORT_INVALID_FORMAT')
    expect(corruptResult.candidates).toEqual([])
  })
})
