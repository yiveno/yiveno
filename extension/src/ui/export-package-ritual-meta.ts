/**
 * 导出包裹标签字段：条数 / 大小 / 日期 / 校验（短校验，非安全哈希）。
 */

/** FNV-1a 32 → 8 位 hex，作快递签「校验」示意。 */
export function shortChecksumHex(bytes: Uint8Array): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= bytes[i]!
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, '0')
}

/** UTF-8 字节视图（标签 size / checksum 同源）。 */
export function utf8Bytes(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

/** 导出体积短写：B / KB / MB（一位小数；<0.1KB 且 >0 → `<0.1 KB`）。 */
export function formatExportByteSize(byteLength: number): string {
  const n = Number.isFinite(byteLength) ? Math.max(0, Math.floor(byteLength)) : 0
  if (n < 1024) {
    return `${n} B`
  }
  const kb = n / 1024
  if (kb < 1024) {
    if (kb < 0.1) return '<0.1 KB'
    return `${kb.toFixed(1)} KB`
  }
  const mb = kb / 1024
  if (mb < 0.1) return '<0.1 MB'
  return `${mb.toFixed(1)} MB`
}

/** 标签日期：YYYY-MM-DD（本地时区日历日）。 */
export function formatExportPackageDate(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate
  if (Number.isNaN(d.getTime())) {
    return '----.--.--'
  }
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export type ExportPackageRitualLabel = {
  itemCount: number
  byteLength: number
  sizeLabel: string
  dateLabel: string
  checksumShort: string
}

/** 由下载结果拼标签（动画旁演前文件已生成）。 */
export function buildExportPackageRitualLabel(input: {
  itemCount: number
  byteLength: number
  checksumShort: string
  exportedAt: string | Date
}): ExportPackageRitualLabel {
  return {
    itemCount: Math.max(0, Math.floor(input.itemCount)),
    byteLength: Math.max(0, Math.floor(input.byteLength)),
    sizeLabel: formatExportByteSize(input.byteLength),
    dateLabel: formatExportPackageDate(input.exportedAt),
    checksumShort: input.checksumShort.slice(0, 8).toLowerCase()
  }
}
