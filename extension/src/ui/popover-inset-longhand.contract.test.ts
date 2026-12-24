/**
 * 契约：popover 定位块内禁「长写 top/right/bottom/left 之后再写 inset 简写」
 * （简写会覆盖已写长写，导致贴顶/居中失效）。
 * 本批收口三处：voice-feedback-banner / AppToastHost / region-capture。
 */
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const REPO_ROOT = resolve(import.meta.dirname, '../../..')

const TARGETS = [
  'extension/src/content/selection-toolbar/voice-feedback-banner-component.css',
  'extension/src/ui/AppToastHost.vue',
  'extension/src/content/selection-toolbar/region-capture.css'
] as const

const LONGHAND = /\b(?:top|right|bottom|left)\s*:/
const INSET_SHORTHAND = /\binset\s*:/

function extractStyle(source: string, path: string): string {
  if (path.endsWith('.css')) return source
  return [...source.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map(m => m[1] ?? '').join('\n')
}

function stripComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '')
}

/** 规则体内：长写出现后若再出现 inset 简写 → 违规。 */
function findShorthandAfterLonghand(css: string): string[] {
  const cleaned = stripComments(css)
  const hits: string[] = []
  for (const m of cleaned.matchAll(/([^{}/]+)\{([^{}]*)\}/g)) {
    const selector = m[1]?.trim() ?? ''
    const body = m[2] ?? ''
    if (!selector || selector.startsWith('@')) continue
    const longIdx = body.search(LONGHAND)
    const insetIdx = body.search(INSET_SHORTHAND)
    if (longIdx >= 0 && insetIdx >= 0 && insetIdx > longIdx) {
      hits.push(`${selector} { … inset 在长写之后 }`)
    }
  }
  return hits
}

describe('popover inset 简写不得覆盖长写', () => {
  it('三处目标无「长写后再写 inset」', () => {
    const allHits: string[] = []
    for (const rel of TARGETS) {
      const full = join(REPO_ROOT, rel)
      const style = extractStyle(readFileSync(full, 'utf8'), full)
      for (const hit of findShorthandAfterLonghand(style)) {
        allHits.push(`${rel} :: ${hit}`)
      }
    }
    expect(allHits, allHits.join('\n')).toEqual([])
  })

  it('region-capture :host 基座无 display，仅 :popover-open 设 block', () => {
    const css = stripComments(readFileSync(join(REPO_ROOT, TARGETS[2]), 'utf8'))
    const hostBase = [...css.matchAll(/:host\s*\{([^{}]*)\}/g)].map(m => m[1] ?? '')
    expect(hostBase.some(body => /\bdisplay\s*:/.test(body))).toBe(false)
    expect(css).toMatch(/:host\(:popover-open\)\s*\{[\s\S]*?display:\s*block/)
  })
})
