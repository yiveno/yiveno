/**
 * 生产剔除证据（源码契约）：
 * bootstrap 仅在 `import.meta.env.DEV` 下动态 import install-cls-probe；
 * 生产 mode 该分支为 false → Vite DCE，产物不含本模块。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

describe('CLS 探针 · 生产剔除契约', () => {
  it('bootstrap-extension-ui 仅 DEV 动态 import install-cls-probe', () => {
    const boot = readFileSync(
      resolve(import.meta.dirname, '../../../pages/shared/bootstrap-extension-ui.ts'),
      'utf8'
    )
    expect(boot).toContain('import.meta.env.DEV')
    expect(boot).toMatch(
      /if\s*\(\s*import\.meta\.env\.DEV\s*\)\s*\{[\s\S]*?import\('@\/infrastructure\/debug\/cls-probe\/install-cls-probe'\)/
    )
    expect(boot).not.toMatch(
      /^import\s+.*from\s+['"]@\/infrastructure\/debug\/cls-probe\/install-cls-probe['"]/m
    )
  })

  it('installClsProbe 入口再守卫 import.meta.env.DEV', () => {
    const install = readFileSync(resolve(import.meta.dirname, 'install-cls-probe.ts'), 'utf8')
    expect(install).toMatch(/if\s*\(\s*!import\.meta\.env\.DEV\s*\)\s*\{[\s\S]*?return/)
  })

  it('回合几何时间线：仅经 install-cls-probe 挂载；入口再守卫 DEV', () => {
    const timeline = readFileSync(
      resolve(import.meta.dirname, 'cls-round-geometry-timeline.ts'),
      'utf8'
    )
    const install = readFileSync(resolve(import.meta.dirname, 'install-cls-probe.ts'), 'utf8')
    expect(timeline).toMatch(/if\s*\(\s*!import\.meta\.env\.DEV\s*\)\s*\{[\s\S]*?return/)
    expect(install).toMatch(/installRoundGeometryTimeline/)
    const conv = readFileSync(
      resolve(import.meta.dirname, '../../../pages/sidepanel/components/RecallConversation.vue'),
      'utf8'
    )
    expect(conv).not.toMatch(/cls-round-geometry-timeline/)
  })
})
