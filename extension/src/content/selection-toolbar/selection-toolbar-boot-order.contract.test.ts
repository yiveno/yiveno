/**
 * content script 自举：须先挂 fns.bootSelectionToolbar 再 side-effect 调用，避免首帧 TypeError。
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const mainSource = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'main.ts'), 'utf8')

describe('划词 content 自举顺序契约', () => {
  it('fns.bootSelectionToolbar 赋值早于 shouldBoot 侧效，且侧效直调 bootSelectionToolbar()', () => {
    const assignIdx = mainSource.indexOf('fns.bootSelectionToolbar = bootSelectionToolbar')
    const bootSideEffectIdx = mainSource.indexOf('if (fns.shouldBootThisInstance())')
    expect(assignIdx).toBeGreaterThan(-1)
    expect(bootSideEffectIdx).toBeGreaterThan(assignIdx)
    expect(mainSource).toMatch(
      /if \(fns\.shouldBootThisInstance\(\)\) \{\s*\n\s*bootSelectionToolbar\(\)/
    )
    expect(mainSource).not.toMatch(
      /if \(fns\.shouldBootThisInstance\(\)\) \{\s*\n\s*fns\.bootSelectionToolbar\(\)/
    )
  })
})
