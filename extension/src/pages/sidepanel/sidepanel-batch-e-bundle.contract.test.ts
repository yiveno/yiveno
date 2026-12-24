/**
 * Batch E/E2：Side Panel 源码契约——PortraitPanel 不直引 application；首帧静态挂载。
 */

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const dir = dirname(fileURLToPath(import.meta.url))
const sidePanelSource = readFileSync(join(dir, 'SidePanel.vue'), 'utf8')
const portraitPanelSource = readFileSync(join(dir, 'components/PortraitPanel.vue'), 'utf8')

describe('Side Panel Batch E 包体积契约', () => {
  it('PortraitPanel 静态引入（E2：~2KB gzip，取消 async 空窗）', () => {
    expect(sidePanelSource).toMatch(
      /import\s+PortraitPanel\s+from\s+['"]@\/pages\/sidepanel\/components\/PortraitPanel\.vue['"]/
    )
    expect(sidePanelSource).not.toContain('defineAsyncComponent')
  })

  it('PortraitPanel 不直引 application 层聚类/叙事', () => {
    expect(portraitPanelSource).not.toContain('@/application/portrait/generate-portrait-clusters')
    expect(portraitPanelSource).not.toContain('@/application/portrait/generate-portrait-narrative')
    expect(portraitPanelSource).toContain('generatePortraitClustersViaBackground')
    expect(portraitPanelSource).toContain('generatePortraitNarrativeViaBackground')
  })

  it('PortraitPanel setup 不缓存 props 回调、不与 prop 同名本地包装', () => {
    const script = portraitPanelSource.slice(
      0,
      portraitPanelSource.indexOf('</script>') === -1
        ? portraitPanelSource.length
        : portraitPanelSource.indexOf('</script>')
    )
    expect(script).not.toMatch(/const\s+\w+\s*=\s*props\.createAssistantTurn\b/)
    expect(script).not.toMatch(/\bfunction\s+t\s*\(/)
    expect(script).not.toMatch(/\bfunction\s+nextTurnId\s*\(/)
    expect(script).not.toMatch(/\bfunction\s+showToastError\s*\(/)
    expect(script).toContain('props.createAssistantTurn(')
    expect(script).toContain('props.t(')
  })

  it('SidePanel 不静态引 application/voice-recall-open', () => {
    // 开面板走 session handoff；pick 纯函数仅 SW/application 侧用，勿静态拖进 Panel 包
    const voiceSource = readFileSync(join(dir, 'use-sidepanel-voice.ts'), 'utf8')
    const pageSource = readFileSync(join(dir, 'use-sidepanel-page.ts'), 'utf8')
    const combined = `${sidePanelSource}\n${pageSource}\n${voiceSource}`
    expect(combined).not.toContain('@/application/recall/voice-recall-open')
    expect(combined).not.toContain('@/core/recall/pick-voice-recall-open-candidate')
    expect(voiceSource).toContain('@/infrastructure/storage/voice-recall-handoff-storage')
  })
})
