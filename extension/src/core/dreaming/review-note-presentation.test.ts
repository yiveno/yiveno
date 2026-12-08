import { describe, expect, it } from 'vitest'

import {
  resolveReviewNotePresentation,
  truncateReviewSourceQuote
} from '@/core/dreaming/review-note-presentation'

describe('review-note-presentation', () => {
  it('无 pageTitle 同文时正文只出现一次（引文/来源标题隐藏）', () => {
    const same = 'Cloudflare Workers quota limits'
    const presentation = resolveReviewNotePresentation({
      text: same,
      sourceQuote: same,
      sourceTitle: same,
      sourceExists: true
    })
    expect(presentation.text).toBe(same)
    expect(presentation.quote).toBeNull()
    expect(presentation.sourceLabel).toBeNull()
    expect(presentation.showSourceLink).toBe(true)
  })

  it('引文与来源标题各异时都保留', () => {
    const presentation = resolveReviewNotePresentation({
      text: '注意配额',
      sourceQuote: 'Workers have a daily request limit',
      sourceTitle: 'Cloudflare Docs',
      sourceExists: true
    })
    expect(presentation.text).toBe('注意配额')
    expect(presentation.quote).toBe('Workers have a daily request limit')
    expect(presentation.sourceLabel).toBe('Cloudflare Docs')
  })

  it('引文截断带省略号', () => {
    const long = 'a'.repeat(140)
    const truncated = truncateReviewSourceQuote(long, 120)
    expect(truncated.endsWith('…')).toBe(true)
    expect(truncated.length).toBe(121)
  })
})
