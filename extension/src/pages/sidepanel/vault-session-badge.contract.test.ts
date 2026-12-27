/**
 * 金库会话角标接线契约：消息推送、清零、滚动换数、RM。
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const dir = dirname(fileURLToPath(import.meta.url))
const read = (rel: string) => readFileSync(join(dir, rel), 'utf8')

const sidePanel = read('SidePanel.vue')
const lifecycle = read('bind-sidepanel-page-lifecycle.ts')
const page = read('use-sidepanel-page.ts')
const header = read('../../ui/AppPageHeader.vue')
const badge = read('../../ui/AppVaultSessionBadge.vue')
const memoryHandler = read('../../background/handlers/memory-handler.ts')
const contextMenu = read('../../background/listeners/context-menu.ts')
const notify = read('../../infrastructure/messaging/notify-excerpt-capture-succeeded.ts')

describe('vault-session-badge 契约', () => {
  it('成功非 duplicate 广播；失败路径不广播', () => {
    expect(notify).toContain("type: 'EXCERPT_CAPTURE_SUCCEEDED'")
    expect(memoryHandler).toContain('notifyExcerptCaptureSucceeded()')
    expect(contextMenu).toContain('notifyExcerptCaptureSucceeded()')
    // 与 flash success 同条件：!duplicate 块内
    expect(memoryHandler).toMatch(
      /if \(!duplicate\) \{[\s\S]*?notifyExcerptCaptureSucceeded\(\)[\s\S]*?bumpExcerptCaptureCount/
    )
    // 失败只闪 error，无成功广播
    expect(memoryHandler).toMatch(/flashActionBadge\('error'\)/)
    const failBlock = memoryHandler.match(
      /} catch \(error\) \{([\s\S]*?)return toErrorResponse\('MEMORY_OPERATION_FAILED'/
    )?.[1]
    expect(failBlock).toBeTruthy()
    expect(failBlock).not.toContain('notifyExcerptCaptureSucceeded')
  })

  it('Side Panel 订消息；进金库 / 关面板清零', () => {
    expect(lifecycle).toContain('vaultBadge.handleExcerptCaptureSucceededPush')
    expect(lifecycle).toContain('vaultBadge.clearVaultSessionSaveCount()')
    expect(lifecycle).toMatch(
      /onUnmounted\(\(\) => \{[\s\S]*?vaultBadge\.clearVaultSessionSaveCount\(\)/
    )
    expect(sidePanel).toContain(':vault-session-save-count="vaultSessionSaveCount"')
    expect(sidePanel).toContain('@vault-entry-click="clearVaultSessionSaveCount"')
    expect(sidePanel).toContain('clearVaultSessionSaveCount()')
    expect(header).toContain("emit('vaultEntryClick')")
    expect(header).toContain('AppVaultSessionBadge')
    expect(page).toContain('useSidepanelVaultSessionBadge')
  })

  it('角标数字：translateY 滚动；panel + standard；可中断；RM 直切', () => {
    expect(badge).toContain("transform: 'translateY(0%)'")
    expect(badge).toContain("transform: 'translateY(-50%)'")
    expect(badge).toContain('MOTION_PANEL_MS = 200')
    expect(badge).toContain('readStandardEasing')
    expect(badge).toContain('--motion-easing-standard')
    expect(badge).toContain('cancelFlight(true)')
    expect(badge).toContain('prefersReducedMotion()')
    expect(badge).toContain('snapTo(n)')
    expect(badge).toContain('app-vault-session-badge--pop')
    expect(badge).toContain('--motion-duration-short')
    expect(badge).toContain('--motion-easing-emphasized')
  })
})
