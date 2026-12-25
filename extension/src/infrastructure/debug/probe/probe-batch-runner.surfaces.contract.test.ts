/**
 * P2-01：批量探针默认覆盖 omnibox + sidepanel 主要面。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { PROBE_BATCH_MAIN_SURFACES } from '@/infrastructure/debug/probe/probe-batch-runner'

describe('probe-batch-runner surfaces', () => {
  it('默认主要面含 omnibox 与 sidepanel', () => {
    expect(PROBE_BATCH_MAIN_SURFACES).toEqual(['omnibox', 'sidepanel'])
  })

  it('runner 源码按 surfaces 循环 recallWithClue，不再写死仅 omnibox', () => {
    const src = readFileSync(resolve(import.meta.dirname, 'probe-batch-runner.ts'), 'utf8')
    expect(src).toContain('PROBE_BATCH_MAIN_SURFACES')
    expect(src).toContain('for (const entry of surfaces)')
    expect(src).toContain('recallService.recallWithClue(casePlan.clue, { entry })')
    expect(src).not.toMatch(/recallWithClue\([^)]*entry:\s*'omnibox'\s*\)/)
  })
})
