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
      get: vi.fn()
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

describe('openWebsiteAccountConnectPage', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.stubEnv('VITE_WEBSITE_URL', 'http://localhost:3001')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('打开 /login?connect_extension=1', async () => {
    const tabsCreate = vi.fn().mockResolvedValue({ id: 1 })
    stubChromeTabs({ create: tabsCreate })

    const { openWebsiteAccountConnectPage } = await import('@/infrastructure/browser/website-page')
    await openWebsiteAccountConnectPage()

    expect(tabsCreate).toHaveBeenCalledWith({
      url: 'http://localhost:3001/login?connect_extension=1&extension_id=ext-id-1',
      active: true
    })
  })

  it('已有同参 login 标签 → 只激活', async () => {
    const tabsUpdate = vi.fn().mockResolvedValue({})
    stubChromeTabs({
      query: vi.fn().mockResolvedValue([
        {
          id: 9,
          windowId: 2,
          url: 'http://localhost:3001/login?connect_extension=1&extension_id=ext-id-1'
        }
      ]),
      update: tabsUpdate,
      create: vi.fn()
    })

    const { openWebsiteAccountConnectPage } = await import('@/infrastructure/browser/website-page')
    await openWebsiteAccountConnectPage()

    expect(tabsUpdate).toHaveBeenCalledWith(9, { active: true })
  })
})

describe('openWebsiteAccountConnectPagePassive', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.stubEnv('VITE_WEBSITE_URL', 'http://localhost:3001')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('后台新建 login connect 页且不聚焦', async () => {
    const tabsCreate = vi.fn().mockResolvedValue({ id: 42 })
    stubChromeTabs({ create: tabsCreate })

    const { openWebsiteAccountConnectPagePassive } =
      await import('@/infrastructure/browser/website-page')
    const tabId = await openWebsiteAccountConnectPagePassive()

    expect(tabId).toBe(42)
    expect(tabsCreate).toHaveBeenCalledWith({
      url: 'http://localhost:3001/login?connect_extension=1&extension_id=ext-id-1',
      active: false
    })
  })
})
