import { describe, expect, it } from 'vitest'

import {
  DETAIL_EXPORT_CLIPBOARD_IMAGE_OMITTED_SUFFIX,
  DETAIL_EXPORT_IMAGE_NOT_SAVED_NOTE,
  DETAIL_EXPORT_IMAGE_URL_MAY_EXPIRED_NOTE,
  buildDetailExportAssetFileName,
  buildDetailExportDownloadFileName,
  mediaUrlMatchKey,
  rewriteDetailExportImages,
  sanitizeDetailExportFileNamePart,
  sanitizeDetailExportSelectedText
} from '@/core/recall/detail-export-media'
import { stripSignedUrlQueryParams } from '@/core/excerpt-format/excerpt-media-url'

describe('detail-export-media', () => {
  it('stripSignedUrlQueryParams 去掉签名参数保留其它', () => {
    const url =
      'https://cdn.example/a.png?w=100&Signature=abc&token=x&Expires=1&Key-Pair-Id=K&Policy=p&X-Amz-Signature=1&se=1'
    const stripped = stripSignedUrlQueryParams(url)
    expect(stripped).toContain('w=100')
    expect(stripped).not.toMatch(/Signature|token|Expires|Key-Pair-Id|Policy|X-Amz-|se=/i)
  })

  it('download：ready 图改相对路径；全文零签名参数', () => {
    const signed = 'https://cdn.example/a.png?Signature=deadbeef&w=10'
    const key = mediaUrlMatchKey(signed)
    const text = `![chart](${signed})\n\n![remote](https://cdn.example/b.png?token=zzz)`
    const assets = new Map([
      [key, { sourceUrlKey: key, relativePath: 'assets/abcdef0123456789.png' }]
    ])
    const result = rewriteDetailExportImages(text, {
      mode: 'download',
      assetsBySourceUrl: assets
    })
    expect(result.text).toContain('![chart](assets/abcdef0123456789.png)')
    expect(result.text).toContain('![remote](https://cdn.example/b.png)')
    expect(result.text).toContain(DETAIL_EXPORT_IMAGE_NOT_SAVED_NOTE)
    expect(result.text).toContain(DETAIL_EXPORT_IMAGE_URL_MAY_EXPIRED_NOTE)
    expect(result.text).not.toMatch(/Signature=|token=/i)
    expect(result.localReadyCount).toBe(1)
    expect(result.missingLocalCount).toBe(1)
  })

  it('clipboard：替换为 alt + 明示，不保留外部地址', () => {
    const text = '![chart](https://cdn.example/a.png?Signature=x)\nplain'
    const result = rewriteDetailExportImages(text, {
      mode: 'clipboard',
      assetsBySourceUrl: new Map()
    })
    expect(result.text).toContain(`chart${DETAIL_EXPORT_CLIPBOARD_IMAGE_OMITTED_SUFFIX}`)
    expect(result.text).not.toContain('https://')
    expect(result.text).toContain('plain')
  })

  it('sanitizeDetailExportSelectedText 去签不改 alt', () => {
    const raw = '![alt text](https://cdn.example/a.png?sig=1&w=2)'
    const out = sanitizeDetailExportSelectedText(raw)
    expect(out).toContain('![alt text](')
    expect(out).toContain('w=2')
    expect(out).not.toContain('sig=')
  })

  it('文件名安全化防路径穿越', () => {
    expect(sanitizeDetailExportFileNamePart('../../etc/passwd')).toBe('etc passwd')
    expect(sanitizeDetailExportFileNamePart('a:b*c?.md')).toBe('a b c .md')
    expect(
      buildDetailExportDownloadFileName({
        format: 'zip',
        dateIsoDay: '2026-12-14',
        titlePart: 'My Notes'
      })
    ).toBe('yiveno-detail-export-My Notes-2026-12-14.zip')
    expect(buildDetailExportAssetFileName('abcdef0123456789ffff', 'image/webp')).toBe(
      'abcdef0123456789.webp'
    )
  })

  it('下载文件名日戳位接入本地日历日（与面单同形 YYYY-MM-DD）', () => {
    const localDay = '2026-12-28'
    expect(buildDetailExportDownloadFileName({ format: 'json', dateIsoDay: localDay })).toBe(
      `yiveno-detail-export-${localDay}.json`
    )
    expect(buildDetailExportDownloadFileName({ format: 'md', dateIsoDay: localDay })).toContain(
      localDay
    )
  })
})
