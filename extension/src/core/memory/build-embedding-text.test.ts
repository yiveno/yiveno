import { describe, expect, it } from 'vitest'

import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import { buildEmbeddingTextFromMemoryItem } from '@/core/memory/build-embedding-text'
import { collectFilterIndexFields } from '@/core/recall/keyword-filter'

describe('buildEmbeddingTextFromMemoryItem · 图片去噪', () => {
  it('长签名地址摘录：embedding 与搜索字段含 alt、不含地址', () => {
    const longUrl =
      'https://cdn.example.com/signed/a.png?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIA' +
      'EXAMPLE%2F20260101%2Fus-east-1%2Fs3%2Faws4_request&X-Amz-Signature=' +
      'abcdef0123456789'.repeat(20)
    const selectedText = `![cats on sofa](${longUrl})\nMore body about feline behavior.`
    const item = createTextExcerptMemoryItem({
      ownerId: 'local',
      sourceLocalProfileId: 'profile-1',
      payload: {
        selectedText,
        pageTitle: 'Page',
        sourceUrl: 'https://example.com/page'
      },
      clues: { title: 'Saved shot' }
    })

    const embedded = buildEmbeddingTextFromMemoryItem(item)
    expect(embedded).toContain('cats on sofa')
    expect(embedded).toContain('feline behavior')
    expect(embedded).not.toContain('X-Amz-Signature')
    expect(embedded).not.toContain('cdn.example.com/signed')

    // 存储值零改动
    expect(item.payload.selectedText).toContain('X-Amz-Signature')
    expect(item.payload.selectedText).toContain('![cats on sofa]')

    const fields = collectFilterIndexFields(item)
    const excerptFields = fields.filter(f => f.field === 'textExcerpt').map(f => f.text)
    expect(excerptFields.some(t => t.includes('cats on sofa'))).toBe(true)
    expect(excerptFields.every(t => !t.includes('X-Amz-Signature'))).toBe(true)
  })
})
