import { describe, expect, it } from 'vitest'

import { parseContainerDimensions } from '@/infrastructure/media/image-container-dimensions'
import {
  makeBomberPngHeader,
  makeHtmlLoginBytes,
  makeJpegWithExifOrientation6,
  makeSvgBytes,
  makeTinyPngBytes
} from '@/infrastructure/media/image-fixtures'
import { sniffImageMagic } from '@/infrastructure/media/image-magic-sniff'
import { stripJpegMetadata } from '@/infrastructure/media/image-exif-strip'

describe('image magic + dimensions', () => {
  it('拒绝 SVG / HTML', () => {
    expect(sniffImageMagic(makeSvgBytes())).toEqual({ ok: false, reason: 'unsupported_type' })
    expect(sniffImageMagic(makeHtmlLoginBytes())).toEqual({
      ok: false,
      reason: 'unsupported_type'
    })
  })

  it('识别 PNG / JPEG', () => {
    expect(sniffImageMagic(makeTinyPngBytes()).ok).toBe(true)
    const jpeg = sniffImageMagic(makeJpegWithExifOrientation6())
    expect(jpeg).toMatchObject({ ok: true, kind: 'jpeg' })
  })

  it('20000×20000 炸弹头 → dimension_exceeded（不进解码器）', () => {
    const bomb = makeBomberPngHeader(20000, 20000)
    const sniff = sniffImageMagic(bomb)
    expect(sniff.ok).toBe(true)
    if (!sniff.ok) {
      return
    }
    const dims = parseContainerDimensions(bomb, sniff.kind)
    expect(dims).toEqual({ ok: false, reason: 'dimension_exceeded' })
  })

  it('JPEG Orientation 6 可解析；剥 EXIF 后无 GPS/相机字面', () => {
    const jpeg = makeJpegWithExifOrientation6()
    const dims = parseContainerDimensions(jpeg, 'jpeg')
    expect(dims.ok).toBe(true)
    if (!dims.ok) {
      return
    }
    expect(dims.dims.orientation).toBe(6)
    expect(dims.dims.width).toBe(2)
    expect(dims.dims.height).toBe(4)

    const stripped = stripJpegMetadata(jpeg)
    const text = new TextDecoder('latin1').decode(stripped)
    expect(text.includes('Exif')).toBe(false)
    expect(text.includes('GPS')).toBe(false)
    expect(text.includes('Canon')).toBe(false)
  })
})
