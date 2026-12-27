/**
 * 本机 Backup JSON 下载（Settings / Side Panel / 登录迁移 Export 共用）。
 * 信封经 buildLocalMemoryBackupEnvelope；禁止页面侧手拼 JSON。
 * 序列化用紧凑 JSON（无缩进），降低大库导出体积。
 *
 * 文件名用 envelope 而非 backup：根 .gitignore 有 `*-backup.*`。
 */

import { formatLocalCalendarDay } from '@/core/common/format-local-calendar-day'
import {
  buildLocalMemoryBackupEnvelope,
  type BuildLocalMemoryBackupInput
} from '@/core/memory/build-local-memory-envelope'
import { shortChecksumHex, utf8Bytes } from '@/core/memory/export-checksum'
import { downloadBlobFile } from '@/infrastructure/browser/clipboard-and-download'

export type DownloadLocalMemoryBackupInput = BuildLocalMemoryBackupInput & {
  /** 完整文件名（含 .json）。 */
  filename: string
}

/** 组包 / 下载结果元数据（供确认中间态仪式；prepare 时尚末触发下载）。 */
export type DownloadLocalMemoryBackupResult = {
  itemCount: number
  byteLength: number
  checksumShort: string
  exportedAt: string
  filename: string
}

export type PreparedLocalMemoryBackup = DownloadLocalMemoryBackupResult & {
  blob: Blob
}

function buildLocalMemoryBackupPrepared(
  input: DownloadLocalMemoryBackupInput
): PreparedLocalMemoryBackup {
  const { filename, ...envelopeInput } = input
  const envelope = buildLocalMemoryBackupEnvelope(envelopeInput)
  const content = JSON.stringify(envelope)
  const bytes = utf8Bytes(content)
  const blob = new Blob([content], { type: 'application/json' })
  return {
    itemCount: Array.isArray(envelope.items) ? envelope.items.length : 0,
    byteLength: bytes.byteLength,
    checksumShort: shortChecksumHex(bytes),
    exportedAt: envelope.exportedAt,
    filename,
    blob
  }
}

/** 仅组包算摘要，不触发浏览器下载（Settings 确认中间态）。 */
export function prepareLocalMemoryBackup(
  input: DownloadLocalMemoryBackupInput
): PreparedLocalMemoryBackup {
  return buildLocalMemoryBackupPrepared(input)
}

/** 构建统一信封并立即触发浏览器下载（紧凑 JSON）；Side Panel / 迁移等直下路径。 */
export function downloadLocalMemoryBackup(
  input: DownloadLocalMemoryBackupInput
): DownloadLocalMemoryBackupResult {
  const prepared = buildLocalMemoryBackupPrepared(input)
  downloadBlobFile({ filename: prepared.filename, blob: prepared.blob })
  const { blob: _blob, ...result } = prepared
  return result
}

/** 按本地日历日拼默认 Backup 文件名（与面单 formatLocalCalendarDay 同一函数）。 */
export function localMemoryBackupFilename(
  prefix: 'yiveno-memory-export' | 'yiveno-residual-backup',
  now: Date = new Date()
): string {
  return `${prefix}-${formatLocalCalendarDay(now)}.json`
}
