import { cyrb53 } from '@/core/import/dedupe-key'

/** 导入撤销用：标题 + 正文 + 批注快照（不含 URL/tags，防误删用户后续编辑）。 */
export function computeImportItemContentHash(input: {
  text: string
  title?: string | undefined
  note?: string | undefined
}): string {
  const parts = [input.text.trim(), (input.title ?? '').trim(), (input.note ?? '').trim()].join(
    '\u001f'
  )
  return (cyrb53(parts, 2) >>> 0).toString(16).padStart(8, '0')
}

export function memoryItemMatchesImportContentHash(
  item: {
    payload: { selectedText: string }
    clues: { title?: string | undefined; note?: string | undefined }
  },
  contentHash: string
): boolean {
  return (
    computeImportItemContentHash({
      text: item.payload.selectedText,
      title: item.clues.title,
      note: item.clues.note
    }) === contentHash
  )
}
