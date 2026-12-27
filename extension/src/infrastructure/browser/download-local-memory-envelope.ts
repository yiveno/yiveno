/**
 * 本机 Backup JSON 下载（Settings / Side Panel / 登录迁移 Export 共用）。
 * 信封经 buildLocalMemoryBackupEnvelope；禁止页面侧手拼 JSON。
 * 序列化用紧凑 JSON（无缩进），降低大库导出体积。
 *
 * 文件名用 envelope 而非 backup：根 .gitignore 有 `*-backup.*`。
 */

import {
  buildLocalMemoryBackupEnvelope,
  type BuildLocalMemoryBackupInput
} from '@/core/memory/build-local-memory-envelope'
import { downloadTextFile } from '@/infrastructure/browser/clipboard-and-download'
import { shortChecksumHex, utf8Bytes } from '@/ui/export-package-ritual-meta'

export type DownloadLocalMemoryBackupInput = BuildLocalMemoryBackupInput & {
  /** 完整文件名（含 .json）。 */
  filename: string
}

/** 下载结果元数据（供完成态包裹仪式旁演；文件已先触发下载）。 */
export type DownloadLocalMemoryBackupResult = {
  itemCount: number
  byteLength: number
  checksumShort: string
  exportedAt: string
  filename: string
}

/** 构建统一信封并触发浏览器下载（紧凑 JSON）；返回体积/校验供仪式标签。 */
export function downloadLocalMemoryBackup(
  input: DownloadLocalMemoryBackupInput
): DownloadLocalMemoryBackupResult {
  const { filename, ...envelopeInput } = input
  const envelope = buildLocalMemoryBackupEnvelope(envelopeInput)
  const content = JSON.stringify(envelope)
  const bytes = utf8Bytes(content)
  downloadTextFile({
    filename,
    content,
    mimeType: 'application/json'
  })
  return {
    itemCount: Array.isArray(envelope.items) ? envelope.items.length : 0,
    byteLength: bytes.byteLength,
    checksumShort: shortChecksumHex(bytes),
    exportedAt: envelope.exportedAt,
    filename
  }
}

/** 按日戳拼默认 Backup 文件名。 */
export function localMemoryBackupFilename(
  prefix: 'yiveno-memory-export' | 'yiveno-residual-backup',
  now: Date = new Date()
): string {
  return `${prefix}-${now.toISOString().slice(0, 10)}.json`
}
