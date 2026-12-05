import { describe, expect, it } from 'vitest'

import { createTextExcerptMemoryItem } from '@/core/memory/create-memory-item'
import {
  getTextExcerptSourceIdentity,
  resolveTextExcerptSource
} from '@/core/memory/text-excerpt-source'

const OWNER = '11111111-1111-4111-8111-111111111111'
const PROFILE = '22222222-2222-4222-8222-222222222222'

function excerpt(input: {
  selectedText?: string
  sourceUrl?: string
  pageTitle?: string
  domain?: string
  sourceLabel?: string
  origin?: 'user' | 'auto_extract'
  captureEntry?: 'selection_toolbar' | 'region_capture' | 'manual' | 'context_menu'
}) {
  return createTextExcerptMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    payload: {
      selectedText: input.selectedText ?? 'Hello world excerpt body',
      pageTitle: input.pageTitle ?? '',
      ...(input.sourceUrl ? { sourceUrl: input.sourceUrl } : {}),
      ...(input.domain ? { domain: input.domain } : {}),
      ...(input.sourceLabel ? { sourceLabel: input.sourceLabel } : {}),
      ...(input.origin ? { origin: input.origin } : {})
    },
    ...(input.captureEntry ? { captureEntry: input.captureEntry } : {})
  })
}

describe('resolveTextExcerptSource', () => {
  it('origin=auto_extract → kind=auto_extract', () => {
    const item = excerpt({
      sourceUrl: 'https://example.com/a',
      pageTitle: 'Page',
      domain: 'example.com',
      origin: 'auto_extract'
    })
    expect(resolveTextExcerptSource(item).kind).toBe('auto_extract')
  })

  it('captureEntry=region_capture → kind=screenshot', () => {
    const item = excerpt({
      sourceUrl: 'https://example.com/a',
      captureEntry: 'region_capture'
    })
    expect(resolveTextExcerptSource(item).kind).toBe('screenshot')
  })

  it('captureEntry=manual → kind=manual', () => {
    const item = excerpt({ captureEntry: 'manual', sourceLabel: 'meeting notes' })
    expect(resolveTextExcerptSource(item).kind).toBe('manual')
  })

  it('其余 → kind=selection', () => {
    const item = excerpt({
      sourceUrl: 'https://example.com/a',
      captureEntry: 'selection_toolbar'
    })
    expect(resolveTextExcerptSource(item).kind).toBe('selection')
  })

  it('provenanceLabel：sourceLabel 优先', () => {
    const item = excerpt({
      sourceUrl: 'https://example.com/a',
      pageTitle: 'Page',
      domain: 'example.com',
      sourceLabel: 'meeting notes'
    })
    expect(resolveTextExcerptSource(item).provenanceLabel).toBe('meeting notes')
  })

  it('provenanceLabel：仅页标题 / 仅域名 / 组合 / 皆空', () => {
    expect(resolveTextExcerptSource(excerpt({ pageTitle: 'Only title' })).provenanceLabel).toBe(
      'Only title'
    )
    expect(
      resolveTextExcerptSource(
        excerpt({
          sourceUrl: 'https://example.com/x',
          pageTitle: '',
          domain: 'example.com'
        })
      ).provenanceLabel
    ).toBe('example.com')
    expect(
      resolveTextExcerptSource(
        excerpt({
          sourceUrl: 'https://example.com/x',
          pageTitle: 'Docs',
          domain: 'example.com'
        })
      ).provenanceLabel
    ).toBe('Docs · example.com')
    expect(resolveTextExcerptSource(excerpt({ pageTitle: '' })).provenanceLabel).toBe('')
  })
})

describe('getTextExcerptSourceIdentity', () => {
  it('sourceUrl 优先；否则 sourceLabel；否则空串', () => {
    expect(
      getTextExcerptSourceIdentity({
        sourceUrl: 'https://example.com/a',
        sourceLabel: 'notes'
      })
    ).toBe('https://example.com/a')
    expect(getTextExcerptSourceIdentity({ sourceLabel: '  notes  ' })).toBe('notes')
    expect(getTextExcerptSourceIdentity({})).toBe('')
  })
})
