/**
 * Chrome omnibox.setDefaultSuggestion 拒空 description。
 * 锁：idle 占位非空；listener 源码不传空串。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { OMNIBOX_IDLE_DEFAULT_DESCRIPTION } from '@/core/recall/omnibox-suggest'

describe('omnibox setDefaultSuggestion description 契约', () => {
  it('idle 占位非空（品牌字）', () => {
    expect(OMNIBOX_IDLE_DEFAULT_DESCRIPTION.trim().length).toBeGreaterThan(0)
    expect(OMNIBOX_IDLE_DEFAULT_DESCRIPTION).toBe('Yiveno')
  })

  it('listener 不向 setDefaultSuggestion 传空 description', () => {
    const src = readFileSync(resolve(import.meta.dirname, 'omnibox.ts'), 'utf8')
    expect(src).toContain('OMNIBOX_IDLE_DEFAULT_DESCRIPTION')
    expect(src).not.toMatch(/setDefaultSuggestion\(\s*\{\s*description:\s*['"]{2}/)
    expect(src).not.toMatch(/description:\s*first\?\.description\s*\?\?\s*['"]{2}/)
  })
})
