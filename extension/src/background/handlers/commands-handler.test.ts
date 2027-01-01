import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  handleGetExtensionCommands,
  handleOpenChromeShortcutsPage,
  handleOpenRecallShell
} from '@/background/handlers/commands-handler'
import {
  CHROME_EXTENSION_SHORTCUTS_URL,
  EDGE_EXTENSION_SHORTCUTS_URL
} from '@/core/commands/command-display'

describe('commands-handler', () => {
  const getAll = vi.fn()
  const tabsCreate = vi.fn(async () => undefined)
  const sidePanelOpen = vi.fn(async () => undefined)
  const windowsGetCurrent = vi.fn(async () => ({ id: 42 }))

  const sessionSet = vi.fn(async () => undefined)
  const sessionRemove = vi.fn(async () => undefined)

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('chrome', {
      commands: { getAll },
      tabs: { create: tabsCreate },
      windows: { getCurrent: windowsGetCurrent, WINDOW_ID_CURRENT: -2 },
      sidePanel: {
        setPanelBehavior: vi.fn(async () => undefined),
        open: sidePanelOpen
      },
      storage: {
        session: {
          set: sessionSet,
          remove: sessionRemove,
          get: vi.fn(async () => ({}))
        }
      }
    })
  })

  it('handleGetExtensionCommands 返回规范化列表', async () => {
    getAll.mockResolvedValue([
      {
        name: '_execute_action',
        description: 'Open Yiveno Recall',
        shortcut: 'Alt+Shift+Y'
      },
      { description: 'orphan' }
    ])

    const response = await handleGetExtensionCommands()
    expect(response.ok).toBe(true)
    if (!response.ok) {
      return
    }

    expect(response.commands).toEqual([
      {
        name: '_execute_action',
        description: 'Open Yiveno Recall',
        shortcut: 'Alt+Shift+Y'
      }
    ])
  })

  it('handleOpenChromeShortcutsPage 打开 Chrome 快捷键页', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 Chrome/120.0.0.0' })
    const response = await handleOpenChromeShortcutsPage()
    expect(response).toEqual({ ok: true })
    expect(tabsCreate).toHaveBeenCalledWith({ url: CHROME_EXTENSION_SHORTCUTS_URL })
  })

  it('handleOpenChromeShortcutsPage 在 Edge 打开 edge:// 快捷键页', async () => {
    vi.stubGlobal('navigator', {
      userAgent: 'Mozilla/5.0 Edg/120.0.0.0 Chrome/120.0.0.0 Safari/537.36'
    })
    const response = await handleOpenChromeShortcutsPage()
    expect(response).toEqual({ ok: true })
    expect(tabsCreate).toHaveBeenCalledWith({ url: EDGE_EXTENSION_SHORTCUTS_URL })
  })

  it('handleOpenRecallShell 打开 Side Panel（WINDOW_ID_CURRENT）', async () => {
    const response = await handleOpenRecallShell()
    expect(response).toEqual({ ok: true })
    expect(windowsGetCurrent).not.toHaveBeenCalled()
    expect(sidePanelOpen).toHaveBeenCalledWith({ windowId: -2 })
  })

  it('handleOpenRecallShell 优先使用 tabId', async () => {
    const response = await handleOpenRecallShell({ tabId: 7 })
    expect(response).toEqual({ ok: true })
    expect(sidePanelOpen).toHaveBeenCalledWith({ tabId: 7 })
    expect(windowsGetCurrent).not.toHaveBeenCalled()
  })

  it('handleOpenRecallShell 带 clue：先 open 再写预填（autoSubmit false）', async () => {
    const order: string[] = []
    sidePanelOpen.mockImplementation(async () => {
      order.push('open')
    })
    sessionSet.mockImplementation(async () => {
      order.push('write')
    })

    const response = await handleOpenRecallShell(
      { tabId: 7 },
      { clue: 'hydration reaction', autoSubmit: false }
    )
    expect(response).toEqual({ ok: true })
    expect(order).toEqual(['open', 'write'])
    expect(sessionSet).toHaveBeenCalledWith({
      'yiveno.recallPrefill': { clue: 'hydration reaction', autoSubmit: false }
    })
  })

  it('handleOpenRecallShell：open 失败但预填已写 → 仍 ok', async () => {
    sidePanelOpen.mockRejectedValueOnce(new Error('already open / gesture'))
    const response = await handleOpenRecallShell(
      { tabId: 7 },
      { clue: 'anne carson', autoSubmit: false }
    )
    expect(response).toEqual({ ok: true })
    expect(sessionSet).toHaveBeenCalled()
  })

  it('handleOpenSourceAndLocateExcerpt：无匹配已有标签时新标签打开原页并在加载完成后发 LOCATE_EXCERPT_IN_PAGE', async () => {
    const { handleOpenSourceAndLocateExcerpt } =
      await import('@/background/handlers/commands-handler')
    const baseUrl = 'https://example.com/article'
    const sendMessage = vi.fn(async () => ({ ok: true, found: true }))
    let updatedListener: ((tabId: number, changeInfo: { status?: string }) => void) | undefined
    const addListener = vi.fn((fn: (tabId: number, changeInfo: { status?: string }) => void) => {
      updatedListener = fn
    })
    const removeListener = vi.fn()
    const tabsQuery = vi.fn(async () => [
      { id: 10, url: `${baseUrl}/other`, status: 'complete', windowId: 1 }
    ])
    const tabsUpdate = vi.fn(async () => undefined)
    const tabsCreateLocate = vi.fn(async () => ({ id: 99, status: 'loading' }))
    const windowsUpdate = vi.fn(async () => undefined)

    vi.stubGlobal('chrome', {
      commands: { getAll },
      tabs: {
        query: tabsQuery,
        update: tabsUpdate,
        create: tabsCreateLocate,
        sendMessage,
        onUpdated: { addListener, removeListener }
      },
      windows: { update: windowsUpdate }
    })

    const response = await handleOpenSourceAndLocateExcerpt({
      url: baseUrl,
      selectedText: 'Target excerpt text',
      contextBefore: 'Before ctx',
      contextAfter: 'After ctx'
    })

    expect(response).toEqual({ ok: true })
    expect(tabsQuery).toHaveBeenCalledWith({})
    expect(tabsUpdate).not.toHaveBeenCalled()
    expect(windowsUpdate).not.toHaveBeenCalled()
    expect(tabsCreateLocate).toHaveBeenCalledWith({
      url: baseUrl,
      active: true
    })
    expect(addListener).toHaveBeenCalledTimes(1)

    updatedListener?.(99, { status: 'complete' })
    await vi.waitFor(() => {
      expect(sendMessage).toHaveBeenCalledWith(99, {
        scope: 'content',
        type: 'LOCATE_EXCERPT_IN_PAGE',
        selectedText: 'Target excerpt text',
        contextBefore: 'Before ctx',
        contextAfter: 'After ctx'
      })
    })
    expect(removeListener).toHaveBeenCalledTimes(1)
  })

  it('handleOpenSourceAndLocateExcerpt：命中已有同 URL 标签（去 hash 比较）时切过去聚焦并直接定位，不新开也不刷新', async () => {
    const { handleOpenSourceAndLocateExcerpt } =
      await import('@/background/handlers/commands-handler')
    const baseUrl = 'https://example.com/article'
    const existingUrl = `${baseUrl}?id=42#old-section`
    const targetUrl = `${baseUrl}?id=42#new-section`
    const sendMessage = vi.fn(async () => ({ ok: true, found: true }))
    const tabsQuery = vi.fn(async () => [
      {
        id: 12,
        windowId: 5,
        url: existingUrl,
        status: 'complete',
        lastAccessed: 2000
      }
    ])
    const tabsUpdate = vi.fn(async () => ({
      id: 12,
      windowId: 5,
      url: existingUrl,
      status: 'complete',
      active: true
    }))
    const tabsCreateLocate = vi.fn(async () => ({ id: 99, status: 'loading' }))
    const windowsUpdate = vi.fn(async () => undefined)

    vi.stubGlobal('chrome', {
      commands: { getAll },
      tabs: {
        query: tabsQuery,
        update: tabsUpdate,
        create: tabsCreateLocate,
        sendMessage
      },
      windows: { update: windowsUpdate }
    })

    const response = await handleOpenSourceAndLocateExcerpt({
      url: targetUrl,
      selectedText: 'Target excerpt text',
      contextBefore: 'Before ctx',
      contextAfter: 'After ctx'
    })

    expect(response).toEqual({ ok: true })
    expect(tabsCreateLocate).not.toHaveBeenCalled()
    expect(tabsUpdate).toHaveBeenCalledWith(12, { active: true })
    expect(windowsUpdate).toHaveBeenCalledWith(5, { focused: true })
    await vi.waitFor(() => {
      expect(sendMessage).toHaveBeenCalledWith(12, {
        scope: 'content',
        type: 'LOCATE_EXCERPT_IN_PAGE',
        selectedText: 'Target excerpt text',
        contextBefore: 'Before ctx',
        contextAfter: 'After ctx'
      })
    })
  })

  it('handleOpenSourceAndLocateExcerpt：多个匹配标签时切最近活跃（lastAccessed 最大）的标签', async () => {
    const { handleOpenSourceAndLocateExcerpt } =
      await import('@/background/handlers/commands-handler')
    const baseUrl = 'https://example.com/article'
    const headingUrl = `${baseUrl}#heading`
    const otherUrl = `${baseUrl}/different`
    const sendMessage = vi.fn(async () => ({ ok: true, found: true }))
    const tabsQuery = vi.fn(async () => [
      {
        id: 21,
        windowId: 2,
        url: baseUrl,
        status: 'complete',
        lastAccessed: 1000
      },
      {
        id: 22,
        windowId: 3,
        url: headingUrl,
        status: 'complete',
        lastAccessed: 5000
      },
      {
        id: 23,
        windowId: 3,
        url: otherUrl,
        status: 'complete',
        lastAccessed: 9999
      }
    ])
    const tabsUpdate = vi.fn(async () => ({
      id: 22,
      windowId: 3,
      url: headingUrl,
      status: 'complete',
      active: true
    }))
    const tabsCreateLocate = vi.fn(async () => ({ id: 99, status: 'loading' }))
    const windowsUpdate = vi.fn(async () => undefined)

    vi.stubGlobal('chrome', {
      commands: { getAll },
      tabs: {
        query: tabsQuery,
        update: tabsUpdate,
        create: tabsCreateLocate,
        sendMessage
      },
      windows: { update: windowsUpdate }
    })

    const response = await handleOpenSourceAndLocateExcerpt({
      url: baseUrl,
      selectedText: 'Target excerpt text'
    })

    expect(response).toEqual({ ok: true })
    expect(tabsCreateLocate).not.toHaveBeenCalled()
    expect(tabsUpdate).toHaveBeenCalledWith(22, { active: true })
    expect(windowsUpdate).toHaveBeenCalledWith(3, { focused: true })
    await vi.waitFor(() => {
      expect(sendMessage).toHaveBeenCalledWith(22, {
        scope: 'content',
        type: 'LOCATE_EXCERPT_IN_PAGE',
        selectedText: 'Target excerpt text'
      })
    })
  })

  it('handleOpenSourceAndLocateExcerpt：拒绝非 http(s) URL', async () => {
    const { handleOpenSourceAndLocateExcerpt } =
      await import('@/background/handlers/commands-handler')
    const response = await handleOpenSourceAndLocateExcerpt({
      url: 'chrome://extensions',
      selectedText: 'anything'
    })

    expect(response.ok).toBe(false)
    if (!response.ok) {
      expect(response.errorCode).toBe('NAVIGATE_TAB_FAILED')
    }
    expect(tabsCreate).not.toHaveBeenCalled()
  })
})
