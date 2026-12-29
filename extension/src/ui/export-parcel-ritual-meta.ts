/**
 * 导出包裹标签字段：条数 / 大小 / 日期 / 校验（短校验，非安全哈希）。
 */

import { formatLocalCalendarDay } from '@/core/common/format-local-calendar-day'
import { shortChecksumHex, utf8Bytes } from '@/core/memory/export-checksum'
import { t } from '@/infrastructure/i18n/t'

/** 宿主经 t() 注入的闭集文案（禁组件内硬编码产品句） */
export type ExportParcelRitualLabels = {
  titlePacking: string
  titleReady: string
  titleDispatching: string
  skipIntro: string
  readyTag: string
  /** packing/sealing 底栏提示 */
  packingHint: string
  /** awaiting-confirm 底栏提示 */
  verifyHint: string
  confirm: string
  cancel: string
  sealedBadge: string
  /** 箱体侧面贵重物品印刷文案 */
  valuableTag: string
  fromLabel: string
  fromValue: string
  toLabel: string
  toValue: string
  itemsLabel: string
  sizeLabel: string
  dateLabel: string
  checksumLabel: string
  formatItems: (formattedCount: string) => string
}

/** 导出体积短写：B / KB / MB（一位小数；<0.1KB 且 >0 → `<0.1 KB`）。 */
export function formatExportParcelByteSize(byteLength: number): string {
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

/** 面单日期：YYYY-MM-DD（本地时区；与下载文件名共用 formatLocalCalendarDay）。 */
export function formatExportParcelDate(isoOrDate: string | Date): string {
  return formatLocalCalendarDay(isoOrDate)
}

export type ExportParcelRitualLabel = {
  itemCount: number
  byteLength: number
  sizeLabel: string
  dateLabel: string
  checksumShort: string
}

/** 递归规范化对象（稳定键序；顶层剥离易变导出时间戳 exportedAt，确保同内容同 CHK）。 */
function canonicalizeChecksumValue(value: unknown, isRoot: boolean): unknown {
  if (Array.isArray(value)) {
    return value.map(item => canonicalizeChecksumValue(item, false))
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>
    const sorted: Record<string, unknown> = {}
    const keys = Object.keys(record).sort()
    for (const key of keys) {
      if (isRoot && key === 'exportedAt') continue
      const next = record[key]
      if (next !== undefined) {
        sorted[key] = canonicalizeChecksumValue(next, false)
      }
    }
    return sorted
  }
  return value
}

/**
 * 内容稳定短校验（FNV-1a 32 → 8 位小写 hex）：
 * - 同内容永远同码，绝不掺入当前时间或随机数
 * - JSON/对象信封自动剥离顶层 exportedAt 并稳定键序，不同导出时刻同内容产生同一 CHK
 */
export function computeExportContentChecksum(
  content: string | Uint8Array | Record<string, unknown>
): string {
  if (content instanceof Uint8Array) {
    return shortChecksumHex(content)
  }
  if (typeof content === 'string') {
    const trimmed = content.trim()
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed: unknown = JSON.parse(trimmed)
        if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return shortChecksumHex(
            utf8Bytes(JSON.stringify(canonicalizeChecksumValue(parsed, true)))
          )
        }
      } catch {
        /* 非 JSON 文本按原内容字节哈希 */
      }
    }
    return shortChecksumHex(utf8Bytes(content))
  }
  return shortChecksumHex(utf8Bytes(JSON.stringify(canonicalizeChecksumValue(content, true))))
}

function normalizeChecksumShort(raw: string): string {
  return raw
    .trim()
    .replace(/^sha-?\d*:/i, '')
    .replace(/^#/, '')
    .slice(0, 8)
    .toLowerCase()
}

export type BuildExportParcelRitualLabelInput =
  | {
      itemCount: number
      byteLength: number
      checksumShort: string
      exportedAt: string | Date
      content?: string | Uint8Array | Record<string, unknown>
    }
  | {
      itemCount: number
      byteLength: number
      checksumShort?: string
      exportedAt: string | Date
      content: string | Uint8Array | Record<string, unknown>
    }

/** 由组包结果拼标签摘要（开仪式前；尚未下载）。传入 content 时按内容稳定哈希，不掺入 exportedAt。 */
export function buildExportParcelRitualLabel(
  input: BuildExportParcelRitualLabelInput
): ExportParcelRitualLabel {
  const checksumShort =
    input.content !== undefined
      ? computeExportContentChecksum(input.content)
      : normalizeChecksumShort(input.checksumShort ?? '')
  return {
    itemCount: Math.max(0, Math.floor(input.itemCount)),
    byteLength: Math.max(0, Math.floor(input.byteLength)),
    sizeLabel: formatExportParcelByteSize(input.byteLength),
    dateLabel: formatExportParcelDate(input.exportedAt),
    checksumShort
  }
}

/**
 * 收件人：账号显示名 → 邮箱 @ 前缀 → 匿名文案（Your highlights / 中文对称）。
 */
export function resolveExportParcelRecipientName(input: {
  displayName?: string | null
  email?: string | null
}): string {
  const name = input.displayName?.trim()
  if (name) return name
  const email = input.email?.trim()
  if (email) {
    const at = email.indexOf('@')
    const prefix = at > 0 ? email.slice(0, at) : email
    if (prefix) return prefix
  }
  return t('export_parcel_ritual_to_anonymous')
}

/** Host 组装闭集 labels（含已解析收件人）。 */
export function buildExportParcelRitualLabels(recipientName: string): ExportParcelRitualLabels {
  return {
    titlePacking: t('export_parcel_ritual_title_packing'),
    titleReady: t('export_parcel_ritual_title_ready'),
    titleDispatching: t('export_parcel_ritual_title_dispatching'),
    skipIntro: t('export_parcel_ritual_skip'),
    readyTag: t('export_parcel_ritual_ready_tag'),
    packingHint: t('export_parcel_ritual_packing_hint'),
    verifyHint: t('export_parcel_ritual_verify_hint'),
    confirm: t('export_parcel_ritual_confirm'),
    cancel: t('export_parcel_ritual_cancel'),
    sealedBadge: t('export_parcel_ritual_sealed_badge'),
    valuableTag: t('export_parcel_ritual_valuable_tag'),
    fromLabel: t('export_parcel_ritual_from_label'),
    fromValue: 'Yiveno',
    toLabel: t('export_parcel_ritual_to_label'),
    toValue: recipientName,
    itemsLabel: t('export_parcel_ritual_items_label'),
    sizeLabel: t('export_parcel_ritual_size_label'),
    dateLabel: t('export_parcel_ritual_date_label'),
    checksumLabel: 'CHK',
    formatItems: formatted => t('export_parcel_ritual_items_value', [formatted])
  }
}
