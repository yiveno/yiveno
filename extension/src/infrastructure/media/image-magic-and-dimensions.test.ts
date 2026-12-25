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

  it('AVIF：major brand=avif 直接认；嵌套 ispe 可解析尺寸（不误杀）', () => {
    // ftyp(avif) + meta(FullBox) > iprp > ipco > ispe(32×48)
    const parts: number[] = []
    const pushBox = (type: string, payload: number[]) => {
      const size = 8 + payload.length
      parts.push((size >>> 24) & 0xff, (size >>> 16) & 0xff, (size >>> 8) & 0xff, size & 0xff)
      for (let i = 0; i < 4; i += 1) {
        parts.push(type.charCodeAt(i)!)
      }
      parts.push(...payload)
    }
    const ftypPayload = [
      ...'avif'.split('').map(c => c.charCodeAt(0)),
      0,
      0,
      0,
      0,
      ...'mif1'.split('').map(c => c.charCodeAt(0))
    ]
    const ispePayload = [
      0,
      0,
      0,
      0, // version+flags
      0,
      0,
      0,
      32, // width
      0,
      0,
      0,
      48 // height
    ]
    // ipco contains ispe
    const ispeSize = 8 + ispePayload.length
    const ipcoPayload = [
      (ispeSize >>> 24) & 0xff,
      (ispeSize >>> 16) & 0xff,
      (ispeSize >>> 8) & 0xff,
      ispeSize & 0xff,
      ...'ispe'.split('').map(c => c.charCodeAt(0)),
      ...ispePayload
    ]
    const iprpPayload: number[] = []
    {
      const size = 8 + ipcoPayload.length
      iprpPayload.push((size >>> 24) & 0xff, (size >>> 16) & 0xff, (size >>> 8) & 0xff, size & 0xff)
      iprpPayload.push(...'ipco'.split('').map(c => c.charCodeAt(0)))
      iprpPayload.push(...ipcoPayload)
    }
    // meta FullBox: version/flags + iprp
    const metaPayload = [0, 0, 0, 0, ...iprpPayload]
    pushBox('ftyp', ftypPayload)
    pushBox('meta', metaPayload)

    const avif = Uint8Array.from(parts)
    const sniff = sniffImageMagic(avif)
    expect(sniff).toEqual({ ok: true, kind: 'avif', mimeType: 'image/avif' })
    if (!sniff.ok) {
      return
    }
    const dims = parseContainerDimensions(avif, sniff.kind)
    expect(dims).toEqual({
      ok: true,
      dims: { width: 32, height: 48, orientation: 1, isAnimated: false, hasAlpha: true }
    })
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
