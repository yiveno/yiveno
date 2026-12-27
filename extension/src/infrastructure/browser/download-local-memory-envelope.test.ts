/**
 * Backup 组包 / 下载：紧凑 JSON；经 envelope 构建。
 */

import { describe, expect, it, vi } from 'vitest'

const downloadBlobFileMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/browser/clipboard-and-download', () => ({
  downloadBlobFile: (...args: unknown[]) => downloadBlobFileMock(...args)
}))

import { formatLocalCalendarDay } from '@/core/common/format-local-calendar-day'
import {
  downloadLocalMemoryBackup,
  localMemoryBackupFilename,
  prepareLocalMemoryBackup
} from '@/infrastructure/browser/download-local-memory-envelope'

describe('localMemoryBackupFilename', () => {
  it('文件名日期=本地日历日（与面单同一 formatLocalCalendarDay）', () => {
    const now = new Date(2026, 11, 28, 22, 30, 0)
    const localDay = formatLocalCalendarDay(now)
    expect(localMemoryBackupFilename('yiveno-memory-export', now)).toBe(
      `yiveno-memory-export-${localDay}.json`
    )
    expect(localDay).toBe('2026-12-28')
    // 禁 UTC 日戳：同刻 toISOString 在西半球可能是 12-29
    expect(localMemoryBackupFilename.toString()).toContain('formatLocalCalendarDay')
    expect(localMemoryBackupFilename.toString()).not.toMatch(/toISOString/)
  })
})

describe('prepareLocalMemoryBackup / downloadLocalMemoryBackup', () => {
  it('prepare 序列化为紧凑 JSON 且不触发下载', () => {
    downloadBlobFileMock.mockClear()
    const prepared = prepareLocalMemoryBackup({
      filename: 'yiveno-memory-export-2026-12-10.json',
      ownerId: 'owner-1',
      items: [{ id: 'a' }],
      memoryNotes: [],
      memoryNotesMeta: null,
      exportedAt: '2026-12-10T00:00:00.000Z'
    })
    expect(downloadBlobFileMock).not.toHaveBeenCalled()
    expect(prepared.blob.type).toContain('json')
    expect(prepared.itemCount).toBe(1)
    expect(prepared.byteLength).toBeGreaterThan(0)
    expect(prepared.checksumShort).toMatch(/^[0-9a-f]{8}$/)
    expect(prepared.exportedAt).toBe('2026-12-10T00:00:00.000Z')
    expect(prepared.filename).toBe('yiveno-memory-export-2026-12-10.json')
  })

  it('download 立即触发 blob 下载；返回条数/字节/校验', () => {
    downloadBlobFileMock.mockClear()
    const result = downloadLocalMemoryBackup({
      filename: 'yiveno-memory-export-2026-12-10.json',
      ownerId: 'owner-1',
      items: [{ id: 'a' }],
      memoryNotes: [],
      memoryNotesMeta: null,
      exportedAt: '2026-12-10T00:00:00.000Z'
    })
    expect(downloadBlobFileMock).toHaveBeenCalledTimes(1)
    const arg = downloadBlobFileMock.mock.calls[0]?.[0] as { filename: string; blob: Blob }
    expect(arg.filename).toBe('yiveno-memory-export-2026-12-10.json')
    expect(arg.blob).toBeInstanceOf(Blob)
    expect(result.itemCount).toBe(1)
    expect(result.byteLength).toBeGreaterThan(0)
    expect(result.checksumShort).toMatch(/^[0-9a-f]{8}$/)
  })
})
