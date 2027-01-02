/**
 * Vault 导入识别自家导出包：嗅探命中 / 完整备份预览明示 / 设置页无独立恢复入口 / 普通 JSON 不误判 / 损坏明示。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { buildZipStore } from '@/core/common/zip-store'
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

function makeSampleBackupJson(): string {
  return JSON.stringify({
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
}

describe('自家 Backup 导入嗅探契约', () => {
  it('设置页无独立恢复入口，仅留导出行且 hint 双语指引走导入划重点', () => {
    const settingsPanels = readFileSync(
      resolve(import.meta.dirname, '../../pages/settings/SettingsSectionPanels.vue'),
      'utf8'
    )
    const settingsPage = readFileSync(
      resolve(import.meta.dirname, '../../pages/settings/Settings.vue'),
      'utf8'
    )
    const settingsData = readFileSync(
      resolve(import.meta.dirname, '../../pages/settings/use-settings-page-data.ts'),
      'utf8'
    )
    const zh = JSON.parse(
      readFileSync(
        resolve(import.meta.dirname, '../../../public/_locales/zh_CN/messages.json'),
        'utf8'
      )
    ) as Record<string, { message: string }>
    const en = JSON.parse(
      readFileSync(
        resolve(import.meta.dirname, '../../../public/_locales/en/messages.json'),
        'utf8'
      )
    ) as Record<string, { message: string }>

    expect(settingsPanels).toContain("t('settings_privacy_export')")
    expect(settingsPanels).toContain("t('settings_privacy_export_media_note')")
    expect(settingsPanels).not.toContain('settings-restore-backup')
    expect(settingsPanels).not.toContain('settings_privacy_restore')
    expect(settingsPanels).not.toContain('restoreFileInputRef')
    expect(settingsPage).not.toContain('ImportUnboxRitualHost')
    expect(settingsData).not.toContain('handlePickRestoreBackupFile')
    expect(settingsData).not.toContain('restoreError')

    // 导出行 hint 双语指明恢复走导入划重点选备份文件
    expect(zh.settings_privacy_export_media_note?.message).toContain('导入划重点')
    expect(en.settings_privacy_export_media_note?.message).toContain('Import highlights')
    // 无用 i18n 键双语同步清理
    expect(zh.settings_privacy_restore).toBeUndefined()
    expect(en.settings_privacy_restore).toBeUndefined()
    expect(zh.import_backup_open_settings_restore).toBeUndefined()
    expect(en.import_backup_open_settings_restore).toBeUndefined()
  })

  it('备份包导入预览明示「完整备份」语义，三数口径不变且确认还原复用后端恢复能力', () => {
    const previewSrc = readFileSync(
      resolve(import.meta.dirname, '../../application/import/preview-local-memory-envelope.ts'),
      'utf8'
    )
    const commitSrc = readFileSync(
      resolve(
        import.meta.dirname,
        '../../application/import/commit-local-memory-envelope-import.ts'
      ),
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
    const zh = JSON.parse(
      readFileSync(
        resolve(import.meta.dirname, '../../../public/_locales/zh_CN/messages.json'),
        'utf8'
      )
    ) as Record<string, { message: string }>
    const en = JSON.parse(
      readFileSync(
        resolve(import.meta.dirname, '../../../public/_locales/en/messages.json'),
        'utf8'
      )
    ) as Record<string, { message: string }>

    expect(previewSrc).toContain('includeDeleted: false')
    expect(previewSrc).toContain('localById.has(fileItem.id)')
    expect(previewSrc).not.toContain('local.updatedAt > fileItem.updatedAt')
    // 预览明示完整备份语义
    expect(modalSrc).toContain('isBackupImport')
    expect(modalSrc).toContain('data-testid="import-preview-full-backup-notice"')
    expect(modalSrc).toContain("t('import_preview_full_backup_badge')")
    expect(modalSrc).toContain("t('import_preview_full_backup_notice')")
    expect(modalSrc).not.toContain('import_backup_open_settings_restore')
    expect(zh.import_format_local_memory_backup?.message).toBe('Yiveno 完整备份')
    expect(en.import_format_local_memory_backup?.message).toBe('Yiveno full backup')
    expect(zh.import_preview_full_backup_badge?.message).toBe('完整备份')
    expect(en.import_preview_full_backup_badge?.message).toBe('Full backup')
    // 后端恢复能力保留（JSON + 保全 zip 媒体还原）
    expect(commitSrc).toContain('importLocalMemoryBackup')
    expect(commitSrc).toContain('importSignOutPreservationZip')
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

  it('导出包（JSON 与退出保全 zip）命中 → local_memory_backup；普通 JSON 不误判', async () => {
    const backup = makeSampleBackupJson()
    const backupResult = await parseImportFile({
      fileName: 'yiveno-memory-export.json',
      bytes: encoder(backup)
    })
    expect(backupResult.kind).toBe('local_memory_backup')
    expect(backupResult.detectedFormat).toBe('local_memory_backup')
    expect(backupResult.backupContent).toContain('hello backup')
    expect(backupResult.backupZipBytes).toBeUndefined()
    expect(backupResult.candidates).toEqual([])

    const preservationZipBytes = buildZipStore([
      { path: 'backup.json', bytes: encoder(backup) },
      { path: 'manifest.json', bytes: encoder('{}') }
    ])
    const zipBackupResult = await parseImportFile({
      fileName: 'yiveno-signout-backup.zip',
      bytes: preservationZipBytes
    })
    expect(zipBackupResult.kind).toBe('local_memory_backup')
    expect(zipBackupResult.detectedFormat).toBe('local_memory_backup')
    expect(zipBackupResult.backupContent).toContain('hello backup')
    expect(zipBackupResult.backupZipBytes).toEqual(preservationZipBytes)
    expect(zipBackupResult.candidates).toEqual([])

    // 普通 JSON 数组不误判
    const plainArray = JSON.stringify([{ text: 'plain-line', title: 'a' }])
    const plainArrayResult = await parseImportFile({
      fileName: 'notes.json',
      bytes: encoder(plainArray)
    })
    expect(plainArrayResult.kind).toBe('candidates')
    expect(plainArrayResult.candidates.length).toBeGreaterThan(0)

    // 普通 JSON 对象（无 ownerId + items 组合）不误判为自家备份
    const plainObject = JSON.stringify({
      title: 'Reading Notes',
      items: [{ text: 'excerpt from another app' }]
    })
    const plainObjectResult = await parseImportFile({
      fileName: 'other-app.json',
      bytes: encoder(plainObject)
    })
    expect(plainObjectResult.kind).toBe('candidates')
    expect(plainObjectResult.detectedFormat).toBe('json')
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
