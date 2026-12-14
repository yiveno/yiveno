/**
 * 超 2MB / 动图首帧：用 mock bitmap 验证编码分支（不依赖真实大图解码）。
 */

import { afterEach, describe, expect, it, vi } from 'vitest'

import { MEMORY_MEDIA_ENCODED_MAX_BYTES } from '@/infrastructure/indexeddb/memory-media-types'
import { processFetchedImageBytes } from '@/infrastructure/media/image-encode-pipeline'
import { makeTinyPngBytes } from '@/infrastructure/media/image-fixtures'

function toAb(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

describe('processFetchedImageBytes oversized / firstFrame', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('超 2MB 静图照片类 → WebP 长边 ≤2048', async () => {
    if (typeof OffscreenCanvas === 'undefined') {
      return
    }
    const raw = new Uint8Array(MEMORY_MEDIA_ENCODED_MAX_BYTES + 100)
    // 伪装 PNG 头 + 真实 IHDR 小图，但 byteLength 超 2MB 走重编码分支
    const tiny = makeTinyPngBytes()
    raw.set(tiny, 0)

    const fakeBitmap = {
      width: 4000,
      height: 3000,
      close: vi.fn()
    } as unknown as ImageBitmap

    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => fakeBitmap)
    )

    // OffscreenCanvas.convertToBlob 产出可控小 WebP
    const originalOffscreen = globalThis.OffscreenCanvas
    class FakeCanvas {
      width: number
      height: number
      constructor(w: number, h: number) {
        this.width = w
        this.height = h
      }
      getContext() {
        return {
          drawImage: vi.fn()
        }
      }
      async convertToBlob(opts: { type: string; quality?: number }) {
        expect(opts.type).toBe('image/webp')
        expect(Math.max(this.width, this.height)).toBeLessThanOrEqual(2048)
        return new Blob([new Uint8Array(1200)], { type: 'image/webp' })
      }
    }
    vi.stubGlobal('OffscreenCanvas', FakeCanvas as unknown as typeof OffscreenCanvas)

    const result = await processFetchedImageBytes(toAb(raw))
    vi.stubGlobal('OffscreenCanvas', originalOffscreen)

    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.artifact.encodedKind).toBe('webp')
    expect(Math.max(result.artifact.width, result.artifact.height)).toBeLessThanOrEqual(2048)
    expect(result.artifact.firstFrameOnly).toBe(false)
  })

  it('超 2MB 动图 → firstFrameOnly', async () => {
    if (typeof OffscreenCanvas === 'undefined') {
      return
    }
    // 最小 GIF89a 头 + 超大填充；parseGif 会因多 0x2c 判动画
    const head = new TextEncoder().encode('GIF89a')
    const raw = new Uint8Array(MEMORY_MEDIA_ENCODED_MAX_BYTES + 200)
    raw.set(head, 0)
    raw[6] = 10
    raw[7] = 0
    raw[8] = 10
    raw[9] = 0
    raw[10] = 0
    // 两个 image separator
    raw[13] = 0x2c
    raw[50] = 0x2c

    const fakeBitmap = {
      width: 100,
      height: 80,
      close: vi.fn()
    } as unknown as ImageBitmap
    vi.stubGlobal(
      'createImageBitmap',
      vi.fn(async () => fakeBitmap)
    )

    class FakeCanvas {
      width: number
      height: number
      constructor(w: number, h: number) {
        this.width = w
        this.height = h
      }
      getContext() {
        return { drawImage: vi.fn() }
      }
      async convertToBlob() {
        return new Blob([new Uint8Array(800)], { type: 'image/webp' })
      }
    }
    vi.stubGlobal('OffscreenCanvas', FakeCanvas as unknown as typeof OffscreenCanvas)

    const result = await processFetchedImageBytes(toAb(raw))
    expect(result.ok).toBe(true)
    if (!result.ok) {
      return
    }
    expect(result.artifact.firstFrameOnly).toBe(true)
    expect(result.artifact.isAnimated).toBe(false)
  })
})
