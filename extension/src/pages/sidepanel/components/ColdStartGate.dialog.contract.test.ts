/**
 * F-16：ColdStartGate 迁原生 dialog showModal；禁 absolute 叠层 + outside-inert。
 */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const dir = import.meta.dirname
const vue = readFileSync(resolve(dir, 'ColdStartGate.vue'), 'utf8')
const sidepanelDir = resolve(dir, '..')

describe('ColdStartGate · F-16 dialog', () => {
  it('根为 dialog + showModal + closedby=none；outside-inert 已删', () => {
    expect(vue).toMatch(/<dialog[\s\S]*ref="dialogRef"/)
    expect(vue).toMatch(/showModal\(/)
    expect(vue).toMatch(/closedby="none"/)
    expect(vue).toMatch(/@cancel="onDialogCancel"/)
    expect(vue).toMatch(/\.cold-start-gate\[open\]/)
    expect(vue).not.toMatch(/setColdStartGateOutsideInert/)
    expect(vue).not.toMatch(/position:\s*absolute/)
    expect(existsSync(resolve(sidepanelDir, 'cold-start-gate-outside-inert.ts'))).toBe(false)
  })
})
