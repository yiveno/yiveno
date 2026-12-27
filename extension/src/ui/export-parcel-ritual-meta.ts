/**
 * 导出包裹标签字段：条数 / 大小 / 日期 / 校验（短校验，非安全哈希）。
 */

import { t } from '@/infrastructure/i18n/t'

/** 宿主经 t() 注入的闭集文案（禁组件内硬编码产品句） */
export type ExportParcelRitualLabels = {
  titlePacking: string
  titleReady: string
  titleDispatching: string
  skipIntro: string
  readyTag: string
  verifyHint: string
  confirm: string
  cancel: string
  sealedBadge: string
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

/** 标签日期：YYYY-MM-DD（本地时区日历日）。 */
export function formatExportParcelDate(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate
  if (Number.isNaN(d.getTime())) {
    return '----.--.--'
  }
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export type ExportParcelRitualLabel = {
  itemCount: number
  byteLength: number
  sizeLabel: string
  dateLabel: string
  checksumShort: string
}

/** 由组包结果拼标签摘要（开仪式前；尚未下载）。 */
export function buildExportParcelRitualLabel(input: {
  itemCount: number
  byteLength: number
  checksumShort: string
  exportedAt: string | Date
}): ExportParcelRitualLabel {
  return {
    itemCount: Math.max(0, Math.floor(input.itemCount)),
    byteLength: Math.max(0, Math.floor(input.byteLength)),
    sizeLabel: formatExportParcelByteSize(input.byteLength),
    dateLabel: formatExportParcelDate(input.exportedAt),
    checksumShort: input.checksumShort.slice(0, 8).toLowerCase()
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
    verifyHint: t('export_parcel_ritual_verify_hint'),
    confirm: t('export_parcel_ritual_confirm'),
    cancel: t('export_parcel_ritual_cancel'),
    sealedBadge: t('export_parcel_ritual_sealed_badge'),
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
