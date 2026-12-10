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
  it('序列化为紧凑 JSON（无缩进空白）', () => {
    downloadTextFileMock.mockClear()
    downloadLocalMemoryBackup({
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
  })
})
