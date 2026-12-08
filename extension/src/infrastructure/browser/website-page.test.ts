import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const getAuthSessionMock = vi.hoisted(() => vi.fn())
const getDeviceSessionMock = vi.hoisted(() => vi.fn())
const readWebsiteAuthUiStateMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/identity/auth-session-service', () => ({
  getAuthSession: getAuthSessionMock
}))

vi.mock('@/infrastructure/identity/device-session-service', () => ({
  getDeviceSession: getDeviceSessionMock
}))

vi.mock('@/infrastructure/auth/website-auth-ui-storage', () => ({
  readWebsiteAuthUiState: readWebsiteAuthUiStateMock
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
    runtime: { id: partial.runtimeId ?? 'ext-id-1', lastError: undefined },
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

describe('openWebsiteAccountPage', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.stubEnv('VITE_WEBSITE_URL', 'http://localhost:3001')
    getAuthSessionMock.mockReset()
    getDeviceSessionMock.mockReset()
    readWebsiteAuthUiStateMock.mockReset()
    getAuthSessionMock.mockResolvedValue({
      accessToken: 'at',
      refreshToken: 'rt',
      userId: '22222222-2222-4222-8222-222222222222'
    })
    getDeviceSessionMock.mockResolvedValue(null)
    readWebsiteAuthUiStateMock.mockResolvedValue(null)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })

  it('官网已是同一账号 → 直接 /account', async () => {
    readWebsiteAuthUiStateMock.mockResolvedValue({
      signedIn: true,
      userId: '22222222-2222-4222-8222-222222222222',
      at: Date.now()
    })
    const tabsCreate = vi.fn().mockResolvedValue({ id: 1 })
    stubChromeTabs({ create: tabsCreate })

    const { openWebsiteAccountPage } = await import('@/infrastructure/browser/website-page')
    await openWebsiteAccountPage()

    expect(tabsCreate).toHaveBeenCalledWith({
      url: 'http://localhost:3001/account?extension_id=ext-id-1',
      active: true
    })
  })

  it('真实 device 同账号 → 直连 /account（不依赖 legacy auth）', async () => {
    getAuthSessionMock.mockResolvedValue(null)
    getDeviceSessionMock.mockResolvedValue({
      userId: '22222222-2222-4222-8222-222222222222',
      deviceToken: 'ydt_' + 'b'.repeat(64),
      deviceId: 'dev-real',
      isAnonymous: false,
      createdAt: new Date().toISOString()
    })
    readWebsiteAuthUiStateMock.mockResolvedValue({
      signedIn: true,
      userId: '22222222-2222-4222-8222-222222222222',
      at: Date.now()
    })
    const tabsCreate = vi.fn().mockResolvedValue({ id: 1 })
    stubChromeTabs({ create: tabsCreate })

    const { openWebsiteAccountPage } = await import('@/infrastructure/browser/website-page')
    await openWebsiteAccountPage()

    expect(tabsCreate).toHaveBeenCalledWith({
      url: 'http://localhost:3001/account?extension_id=ext-id-1',
      active: true
    })
  })

  it('官网未登录 → /auth/from-extension 反向接通', async () => {
    readWebsiteAuthUiStateMock.mockResolvedValue({
      signedIn: false,
      at: Date.now()
    })
    const tabsCreate = vi.fn().mockResolvedValue({ id: 1 })
    stubChromeTabs({ create: tabsCreate })

    const { openWebsiteAccountPage } = await import('@/infrastructure/browser/website-page')
    await openWebsiteAccountPage()

    expect(tabsCreate).toHaveBeenCalledWith({
      url: 'http://localhost:3001/auth/from-extension?extension_id=ext-id-1&next=%2Faccount',
      active: true
    })
  })

  it('反向接通遇空 /login 标签 → 改址到 from-extension，不停在登录表单', async () => {
    readWebsiteAuthUiStateMock.mockResolvedValue({
      signedIn: false,
      at: Date.now()
    })
    const tabsUpdate = vi.fn().mockResolvedValue({})
    const tabsCreate = vi.fn()
    stubChromeTabs({
      query: vi.fn().mockResolvedValue([
        {
          id: 21,
          windowId: 2,
          url: 'http://localhost:3001/login/?next=%2Faccount'
        }
      ]),
      update: tabsUpdate,
      create: tabsCreate
    })

    const { openWebsiteAccountPage } = await import('@/infrastructure/browser/website-page')
    await openWebsiteAccountPage()

    expect(tabsCreate).not.toHaveBeenCalled()
    expect(tabsUpdate).toHaveBeenCalledWith(21, {
      url: 'http://localhost:3001/auth/from-extension?extension_id=ext-id-1&next=%2Faccount',
      active: true
    })
  })

  it('直连 /account 遇旧 /login 标签 → 改址到 /account', async () => {
    readWebsiteAuthUiStateMock.mockResolvedValue({
      signedIn: true,
      userId: '22222222-2222-4222-8222-222222222222',
      at: Date.now()
    })
    const tabsUpdate = vi.fn().mockResolvedValue({})
    const tabsCreate = vi.fn()
    stubChromeTabs({
      query: vi.fn().mockResolvedValue([
        {
          id: 31,
          windowId: 2,
          url: 'http://localhost:3001/login'
        }
      ]),
      update: tabsUpdate,
      create: tabsCreate
    })

    const { openWebsiteAccountPage } = await import('@/infrastructure/browser/website-page')
    await openWebsiteAccountPage()

    expect(tabsCreate).not.toHaveBeenCalled()
    expect(tabsUpdate).toHaveBeenCalledWith(31, {
      url: 'http://localhost:3001/account?extension_id=ext-id-1',
      active: true
    })
  })

  it('同账号已在 /account → 只激活', async () => {
    readWebsiteAuthUiStateMock.mockResolvedValue({
      signedIn: true,
      userId: '22222222-2222-4222-8222-222222222222',
      at: Date.now()
    })
    const tabsUpdate = vi.fn().mockResolvedValue({})
    stubChromeTabs({
      query: vi.fn().mockResolvedValue([
        {
          id: 3,
          windowId: 2,
          url: 'http://localhost:3001/account?extension_id=ext-id-1'
        }
      ]),
      update: tabsUpdate,
      create: vi.fn()
    })

    const { openWebsiteAccountPage } = await import('@/infrastructure/browser/website-page')
    await openWebsiteAccountPage()

    expect(tabsUpdate).toHaveBeenCalledWith(3, { active: true })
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

  it('打开账户页并带 connect_extension', async () => {
    stubChromeTabs({
      create: vi.fn(async () => ({ id: 1 }))
    })

    const { openWebsiteAccountConnectPage } = await import('@/infrastructure/browser/website-page')
    await openWebsiteAccountConnectPage()

    expect(chrome.tabs.create).toHaveBeenCalledWith({
      url: 'http://localhost:3001/account?connect_extension=1&extension_id=ext-id-1',
      active: true
    })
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
    vi.doUnmock('@/infrastructure/browser/focus-or-open-tab')
  })

  it('以 forceNew、activeOnCreate false、focusWindow false 调 focusOrOpenTab 并返回 tabId', async () => {
    stubChromeTabs({})
    type FocusArg = {
      targetUrl: string
      forceNew?: boolean
      activeOnCreate?: boolean
      focusWindow?: boolean
      logScope?: string
      match: { kind: string; match: (url: string) => boolean }
    }
    const focusOrOpenTabMock = vi.fn(async (_input: FocusArg) => ({
      status: 'created' as const,
      tabId: 55
    }))
    vi.doMock('@/infrastructure/browser/focus-or-open-tab', () => ({
      focusOrOpenTab: focusOrOpenTabMock,
      isSameOriginPathTabUrl: vi.fn(),
      normalizeUrlPathname: (pathname: string) => pathname.replace(/\/+$/, '') || '/'
    }))

    const { openWebsiteAccountConnectPagePassive } =
      await import('@/infrastructure/browser/website-page')
    const tabId = await openWebsiteAccountConnectPagePassive()

    expect(tabId).toBe(55)
    expect(focusOrOpenTabMock).toHaveBeenCalledWith(
      expect.objectContaining({
        targetUrl: 'http://localhost:3001/account?connect_extension=1&extension_id=ext-id-1',
        forceNew: true,
        activeOnCreate: false,
        focusWindow: false,
        logScope: 'Auth'
      })
    )
    const arg = focusOrOpenTabMock.mock.calls[0]?.[0]
    expect(arg).toBeDefined()
    expect(arg!.match.kind).toBe('predicate')
    expect(arg!.match.match('http://localhost:3001/account')).toBe(false)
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

  it('已有 /login 标签则激活，不 create', async () => {
    const tabsUpdate = vi.fn().mockResolvedValue({})
    const windowsUpdate = vi.fn().mockResolvedValue({})
    const tabsCreate = vi.fn()
    stubChromeTabs({
      query: vi.fn().mockResolvedValue([
        {
          id: 11,
          windowId: 3,
          url: 'http://localhost:3001/login?connect_extension=1&extension_id=ext-id-1'
        }
      ]),
      update: tabsUpdate,
      create: tabsCreate,
      windowsUpdate
    })

    const { openWebsiteLoginPage } = await import('@/infrastructure/browser/website-page')
    await openWebsiteLoginPage(
      'http://localhost:3001/login?connect_extension=1&extension_id=ext-id-1'
    )

    expect(tabsCreate).not.toHaveBeenCalled()
    expect(tabsUpdate).toHaveBeenCalledWith(11, { active: true })
    expect(windowsUpdate).toHaveBeenCalledWith(3, { focused: true })
  })

  it('已有纯 /login 时 Connect 入口改址补参', async () => {
    const tabsUpdate = vi.fn().mockResolvedValue({})
    stubChromeTabs({
      query: vi.fn().mockResolvedValue([
        {
          id: 12,
          windowId: 1,
          url: 'http://localhost:3001/login'
        }
      ]),
      update: tabsUpdate,
      create: vi.fn()
    })

    const { openWebsiteLoginPage } = await import('@/infrastructure/browser/website-page')
    await openWebsiteLoginPage(
      'http://localhost:3001/login?connect_extension=1&extension_id=ext-id-1'
    )

    expect(tabsUpdate).toHaveBeenCalledWith(12, {
      url: 'http://localhost:3001/login?connect_extension=1&extension_id=ext-id-1',
      active: true
    })
  })

  it('无登录标签则 create', async () => {
    const tabsCreate = vi.fn().mockResolvedValue({ id: 1 })
    stubChromeTabs({
      query: vi.fn().mockResolvedValue([{ id: 1, url: 'http://localhost:3001/' }]),
      create: tabsCreate
    })

    const { openWebsiteLoginPage } = await import('@/infrastructure/browser/website-page')
    await openWebsiteLoginPage(
      'http://localhost:3001/login?connect_extension=1&extension_id=ext-id-1'
    )

    expect(tabsCreate).toHaveBeenCalledWith({
      url: 'http://localhost:3001/login?connect_extension=1&extension_id=ext-id-1',
      active: true
    })
  })
})
