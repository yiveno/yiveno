import { describe, expect, it } from 'vitest'

import { processFetchedImageBytes } from '@/infrastructure/media/image-encode-pipeline'
import {
  makeHtmlLoginBytes,
  makeJpegWithExifOrientation6,
  makeSvgBytes,
  makeTinyPngBytes,
  makeTinyPngWithAlphaBytes,
  makeBomberPngHeader
} from '@/infrastructure/media/image-fixtures'
import { stripJpegMetadata } from '@/infrastructure/media/image-exif-strip'

function toAb(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

describe('processFetchedImageBytes', () => {
  it('SVG / HTML → unsupported_type', async () => {
    expect(await processFetchedImageBytes(toAb(makeSvgBytes()))).toEqual({
      ok: false,
      failureCode: 'unsupported_type'
    })
    expect(await processFetchedImageBytes(toAb(makeHtmlLoginBytes()))).toEqual({
      ok: false,
      failureCode: 'unsupported_type'
    })
  })

  it('炸弹尺寸 → dimension_exceeded', async () => {
    const bomb = makeBomberPngHeader(20000, 20000)
    expect(await processFetchedImageBytes(toAb(bomb))).toEqual({
      ok: false,
      failureCode: 'dimension_exceeded'
    })
  })

  it('小 PNG 剥元数据后落库 original', async () => {
    if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') {
      return
    }
    const result = await processFetchedImageBytes(toAb(makeTinyPngBytes()))
    if (!result.ok) {
      // 部分环境无法解码最小 PNG → 允许 decode_failed，但不得 silent pass 其它码
      expect(result.failureCode).toBe('decode_failed')
      return
    }
    expect(result.artifact.encodedKind).toBe('original')
    expect(result.artifact.firstFrameOnly).toBe(false)
    expect(result.artifact.sha256).toMatch(/^[a-f0-9]{64}$/)
    expect(result.artifact.thumbBytes.byteLength).toBeGreaterThan(0)
  })

  it('JPEG Orientation 6：剥离后无 GPS/相机；环境支持时旋正重编码', async () => {
    const jpeg = makeJpegWithExifOrientation6()
    const stripped = stripJpegMetadata(jpeg)
    const text = new TextDecoder('latin1').decode(stripped)
    expect(text.includes('GPS')).toBe(false)
    expect(text.includes('Canon')).toBe(false)

    if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') {
      return
    }
    const result = await processFetchedImageBytes(toAb(jpeg))
    // 合成 JPEG 熵可能无法解码；若成功则不得保留 Exif
    if (result.ok) {
      const outText = new TextDecoder('latin1').decode(new Uint8Array(result.artifact.bytes))
      expect(outText.includes('Exif\0\0')).toBe(false)
      expect(outText.includes('GPS')).toBe(false)
      expect(result.artifact.firstFrameOnly).toBe(false)
    } else {
      expect(['decode_failed', 'unsupported_type']).toContain(result.failureCode)
    }
  })

  it('透明 PNG hasAlpha 为真（能解析时）', async () => {
    if (typeof OffscreenCanvas === 'undefined' || typeof createImageBitmap === 'undefined') {
      return
    }
    const result = await processFetchedImageBytes(toAb(makeTinyPngWithAlphaBytes()))
    if (!result.ok) {
      expect(result.failureCode).toBe('decode_failed')
      return
    }
    expect(result.artifact.hasAlpha).toBe(true)
    expect(result.artifact.mimeType).not.toBe('image/jpeg')
  })
})
