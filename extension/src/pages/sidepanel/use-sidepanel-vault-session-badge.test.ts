/**
 * 金库会话角标：成功 +1、失败/非法不加、进金库清零、关面板清零。
 */
import { describe, expect, it } from 'vitest'

import { UI_MESSAGE_SCOPE } from '@/core/messaging/ui-messages'
import { useSidepanelVaultSessionBadge } from '@/pages/sidepanel/use-sidepanel-vault-session-badge'

describe('useSidepanelVaultSessionBadge', () => {
  it('成功推送 +1；连发累加', () => {
    const badge = useSidepanelVaultSessionBadge()
    expect(badge.vaultSessionSaveCount.value).toBe(0)
    badge.handleExcerptCaptureSucceededPush({
      scope: UI_MESSAGE_SCOPE,
      type: 'EXCERPT_CAPTURE_SUCCEEDED'
    })
    expect(badge.vaultSessionSaveCount.value).toBe(1)
    badge.handleExcerptCaptureSucceededPush({
      scope: UI_MESSAGE_SCOPE,
      type: 'EXCERPT_CAPTURE_SUCCEEDED'
    })
    expect(badge.vaultSessionSaveCount.value).toBe(2)
  })

  it('失败 / 非法消息不加', () => {
    const badge = useSidepanelVaultSessionBadge()
    badge.handleExcerptCaptureSucceededPush({
      scope: UI_MESSAGE_SCOPE,
      type: 'EXCERPT_CAPTURE_SUCCEEDED'
    })
    expect(badge.vaultSessionSaveCount.value).toBe(1)

    badge.handleExcerptCaptureSucceededPush(null)
    badge.handleExcerptCaptureSucceededPush({
      scope: 'background',
      type: 'EXCERPT_CAPTURE_SUCCEEDED'
    })
    badge.handleExcerptCaptureSucceededPush({
      scope: UI_MESSAGE_SCOPE,
      type: 'CHROME_BOOKMARK_TREE_CHANGED'
    })
    badge.handleExcerptCaptureSucceededPush({
      scope: UI_MESSAGE_SCOPE,
      type: 'EXCERPT_CAPTURE_FAILED'
    })
    expect(badge.vaultSessionSaveCount.value).toBe(1)
  })

  it('进金库清零', () => {
    const badge = useSidepanelVaultSessionBadge()
    badge.handleExcerptCaptureSucceededPush({
      scope: UI_MESSAGE_SCOPE,
      type: 'EXCERPT_CAPTURE_SUCCEEDED'
    })
    badge.handleExcerptCaptureSucceededPush({
      scope: UI_MESSAGE_SCOPE,
      type: 'EXCERPT_CAPTURE_SUCCEEDED'
    })
    expect(badge.vaultSessionSaveCount.value).toBe(2)
    badge.clearVaultSessionSaveCount()
    expect(badge.vaultSessionSaveCount.value).toBe(0)
  })

  it('关面板清零不跨会话攒数（再次 +1 从 0 起）', () => {
    const badge = useSidepanelVaultSessionBadge()
    badge.handleExcerptCaptureSucceededPush({
      scope: UI_MESSAGE_SCOPE,
      type: 'EXCERPT_CAPTURE_SUCCEEDED'
    })
    expect(badge.vaultSessionSaveCount.value).toBe(1)
    // 模拟 onUnmounted
    badge.clearVaultSessionSaveCount()
    expect(badge.vaultSessionSaveCount.value).toBe(0)
    badge.handleExcerptCaptureSucceededPush({
      scope: UI_MESSAGE_SCOPE,
      type: 'EXCERPT_CAPTURE_SUCCEEDED'
    })
    expect(badge.vaultSessionSaveCount.value).toBe(1)
  })
})
