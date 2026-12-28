/**
 * Vault 导入：自家 Backup 预览（与 md 条目路径同口径：按库内现状）。
 * 新增 = 库内无此 id（含软删可再上架）；库内已有 = 存活同 id；无法识别 = schema 失败。
 * 面单 / 确认只报真实新增；newer-wins 落库仍由 confirm 路径负责。
 */
import type { ImportPreviewResult, ImportPreviewSample } from '@/application/import/import-types'
import { parseLocalMemoryBackup } from '@/core/memory/parse-local-memory-export'
import { MemoryItemSchema, type MemoryItem } from '@/core/memory/memory-item'
import { getCurrentOwnerId } from '@/infrastructure/identity/local-profile-service'
import { memoryItemRepository } from '@/infrastructure/indexeddb/memory-item-repository'

export type PreviewLocalMemoryBackupDeps = {
  getOwnerId: () => Promise<string>
  listAllByOwnerId: (ownerId: string, options: { includeDeleted: boolean }) => Promise<MemoryItem[]>
}

const defaultDeps: PreviewLocalMemoryBackupDeps = {
  getOwnerId: getCurrentOwnerId,
  listAllByOwnerId: (ownerId, options) => memoryItemRepository.listAllByOwnerId(ownerId, options)
}

function toSample(item: MemoryItem, originPath: string): ImportPreviewSample {
  if (item.type === 'text_excerpt') {
    return {
      ...(item.clues.title ? { title: item.clues.title } : {}),
      text: item.payload.selectedText,
      ...(item.payload.sourceUrl ? { sourceUrl: item.payload.sourceUrl } : {}),
      originPath
    }
  }
  return {
    ...(item.payload.title ? { title: item.payload.title } : {}),
    text: item.payload.url,
    sourceUrl: item.payload.url,
    originPath
  }
}

/**
 * 解析 Backup 并按库内存活条目分桶预览（不落库）。
 */
export async function previewLocalMemoryBackup(
  content: string,
  deps: PreviewLocalMemoryBackupDeps = defaultDeps
): Promise<ImportPreviewResult> {
  const parsed = parseLocalMemoryBackup(content)
  const ownerId = await deps.getOwnerId()
  // 与 md 路径一致：软删不计入「库内已有」
  const localItems = await deps.listAllByOwnerId(ownerId, { includeDeleted: false })
  const localById = new Map(localItems.map(item => [item.id, item]))

  let newCount = 0
  let duplicateCount = 0
  let unrecognizedCount = 0
  const sampleNewEntries: ImportPreviewSample[] = []

  for (let index = 0; index < parsed.items.length; index += 1) {
    const raw = parsed.items[index]
    const withOwner =
      typeof raw === 'object' && raw != null
        ? { ...(raw as Record<string, unknown>), ownerId }
        : raw
    const itemParsed = MemoryItemSchema.safeParse(withOwner)
    if (!itemParsed.success) {
      unrecognizedCount += 1
      continue
    }
    const fileItem = itemParsed.data
    if (localById.has(fileItem.id)) {
      duplicateCount += 1
      continue
    }
    newCount += 1
    if (sampleNewEntries.length < 5) {
      sampleNewEntries.push(toSample(fileItem, `backup#${index + 1}`))
    }
  }

  return {
    newCount,
    duplicateCount,
    withinBatchDuplicateCount: 0,
    sampleNewEntries,
    unrecognizedCount
  }
}
