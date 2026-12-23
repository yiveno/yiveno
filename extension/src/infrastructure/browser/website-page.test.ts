import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const focusOrOpenSettingsTabMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/browser/extension-tab', () => ({
  focusOrOpenSettingsTab: focusOrOpenSettingsTabMock
}))

/** focusOrOpenTab 现写 session tabId；测试需提供 storage.session。 */
function stubChromeTabs(partial: {
  runtimeId?: string
  query?: ReturnType<typeof vi.fn>
  create?: ReturnType<typeof vi.fn>
  update?: ReturnType<typeof vi.fn>
  windowsUpdate?: ReturnType<typeof vi.fn>
  get?: ReturnType<typeof vi.fn>
}) {
  vi.stubGlobal('chrome', {
    runtime: {
      id: partial.runtimeId ?? 'ext-id-1',
      lastError: undefined,
      getURL: (path: string) => `chrome-extension://test/${path}`
    },
    tabs: {
      query: partial.query ?? vi.fn().mockResolvedValue([]),
      create: partial.create ?? vi.fn().mockResolvedValue({ id: 1 }),
      update: partial.update ?? vi.fn().mockResolvedValue({}),
      get: partial.get ?? vi.fn()
    },
    windows: { update: partial.windowsUpdate ?? vi.fn().mockResolvedValue({}) },
    storage: {
      session: {
        get: vi.fn().mockResolvedValue({}),
        set: vi.fn().mockResolvedValue(undefined),
        remove: vi.fn().mockResolvedValue(undefined)
      }
    }
  })
}

describe('openExtensionAccountSettings', () => {
  beforeEach(() => {
    vi.resetModules()
    focusOrOpenSettingsTabMock.mockReset()
    focusOrOpenSettingsTabMock.mockResolvedValue(true)
    stubChromeTabs({})
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('打开 Settings 账户分区', async () => {
    const { openExtensionAccountSettings } = await import('@/infrastructure/browser/website-page')
    await openExtensionAccountSettings()
    expect(focusOrOpenSettingsTabMock).toHaveBeenCalledWith({ section: 'account' })
  })

  it('打开失败时抛错', async () => {
    focusOrOpenSettingsTabMock.mockResolvedValueOnce(false)
    const { openExtensionAccountSettings } = await import('@/infrastructure/browser/website-page')
    await expect(openExtensionAccountSettings()).rejects.toThrow('open_settings_account_failed')
  })
})

describe('openWebsiteLoginPage', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.stubEnv('VITE_WEBSITE_URL', 'http://localhost:3001')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('已有 /login 标签时强制改址（不保留旧 SPA 态）', async () => {
    const tabsUpdate = vi.fn().mockResolvedValue({})
    const tabsQuery = vi.fn().mockResolvedValue([
      {
        id: 42,
        windowId: 1,
        url: 'http://localhost:3001/login'
      }
    ])
    stubChromeTabs({
      query: tabsQuery,
      update: tabsUpdate,
      windowsUpdate: vi.fn().mockResolvedValue({})
    })

    const { openWebsiteLoginPage } = await import('@/infrastructure/browser/website-page')
    await openWebsiteLoginPage(
      'http://localhost:3001/login?connect_extension=1&extension_id=ext-id-1'
    )

    expect(tabsUpdate).toHaveBeenCalledWith(
      42,
      expect.objectContaining({
        url: 'http://localhost:3001/login?connect_extension=1&extension_id=ext-id-1',
        active: true
      })
    )
  })

  it('无匹配标签时新建', async () => {
    const tabsCreate = vi.fn().mockResolvedValue({ id: 7, windowId: 1 })
    stubChromeTabs({ create: tabsCreate, query: vi.fn().mockResolvedValue([]) })

    const { openWebsiteLoginPage } = await import('@/infrastructure/browser/website-page')
    await openWebsiteLoginPage('http://localhost:3001/login')

    expect(tabsCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        url: 'http://localhost:3001/login',
        active: true
      })
    )
  })
})
