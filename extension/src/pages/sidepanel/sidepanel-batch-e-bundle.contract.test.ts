/**
 * Batch E：Side Panel 源码契约——首帧不静态拖画像 application / 异步加载 PortraitPanel。
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const dir = dirname(fileURLToPath(import.meta.url))
const sidePanelSource = readFileSync(join(dir, 'SidePanel.vue'), 'utf8')
const portraitPanelSource = readFileSync(join(dir, 'components/PortraitPanel.vue'), 'utf8')

describe('Side Panel Batch E 包体积契约', () => {
  it('PortraitPanel 经 defineAsyncComponent 异步加载', () => {
    expect(sidePanelSource).toContain('defineAsyncComponent')
    expect(sidePanelSource).toMatch(/defineAsyncComponent\s*\(\s*\(\)\s*=>\s*import\(/)
    expect(sidePanelSource).not.toMatch(
      /import\s+PortraitPanel\s+from\s+['"]@\/pages\/sidepanel\/components\/PortraitPanel\.vue['"]/
    )
  })

  it('PortraitPanel 不直引 application 层聚类/叙事', () => {
    expect(portraitPanelSource).not.toContain('@/application/portrait/generate-portrait-clusters')
    expect(portraitPanelSource).not.toContain('@/application/portrait/generate-portrait-narrative')
    expect(portraitPanelSource).toContain('generatePortraitClustersViaBackground')
    expect(portraitPanelSource).toContain('generatePortraitNarrativeViaBackground')
  })
})
