/**
 * Backup 下载：紧凑 JSON；经 envelope 构建。
 */

import { describe, expect, it, vi } from 'vitest'

const downloadTextFileMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/browser/clipboard-and-download', () => ({
  downloadTextFile: (...args: unknown[]) => downloadTextFileMock(...args)
}))

import { downloadLocalMemoryBackup } from '@/infrastructure/browser/download-local-memory-envelope'

describe('downloadLocalMemoryBackup', () => {
  it('序列化为紧凑 JSON（无缩进空白）；返回条数/字节/校验供仪式', () => {
    downloadTextFileMock.mockClear()
    const result = downloadLocalMemoryBackup({
      filename: 'yiveno-memory-export-2026-12-10.json',
      ownerId: 'owner-1',
      items: [{ id: 'a' }],
      memoryNotes: [],
      memoryNotesMeta: null,
      exportedAt: '2026-12-10T00:00:00.000Z'
    })
    expect(downloadTextFileMock).toHaveBeenCalledTimes(1)
    const arg = downloadTextFileMock.mock.calls[0]?.[0] as { content: string }
    expect(arg.content).not.toMatch(/\n\s+/)
    expect(arg.content).toContain('"formatVersion":2')
    expect(JSON.parse(arg.content)).toMatchObject({
      ownerId: 'owner-1',
      items: [{ id: 'a' }]
    })
    expect(result.itemCount).toBe(1)
    expect(result.byteLength).toBeGreaterThan(0)
    expect(result.checksumShort).toMatch(/^[0-9a-f]{8}$/)
    expect(result.exportedAt).toBe('2026-12-10T00:00:00.000Z')
    expect(result.filename).toBe('yiveno-memory-export-2026-12-10.json')
  })
})
