import { beforeEach, describe, expect, it, vi } from 'vitest'

const createMock = vi.fn()
const clearMock = vi.fn()
const onClickedAddListener = vi.fn()
const openRecallSidePanel = vi.fn()
const sessionGet = vi.fn()
const sessionSet = vi.fn()
const sessionRemove = vi.fn()
const tabsGet = vi.fn()
const tabsUpdate = vi.fn()
const windowsUpdate = vi.fn()

vi.stubGlobal('chrome', {
  runtime: { getURL: (path: string) => `chrome-extension://id/${path}` },
  notifications: {
    create: (...args: unknown[]) => createMock(...args),
    clear: (...args: unknown[]) => clearMock(...args),
    onClicked: { addListener: onClickedAddListener }
  },
  tabs: {
    get: (...args: unknown[]) => tabsGet(...args),
    update: (...args: unknown[]) => tabsUpdate(...args)
  },
  windows: {
    update: (...args: unknown[]) => windowsUpdate(...args)
  },
  storage: {
    session: {
      get: (...args: unknown[]) => sessionGet(...args),
      set: (...args: unknown[]) => sessionSet(...args),
      remove: (...args: unknown[]) => sessionRemove(...args)
    }
  }
})

const getUserSettingsMock = vi.hoisted(() =>
  vi.fn(async () => ({ voiceResultNotificationEnabled: true }))
)

vi.mock('@/infrastructure/browser/side-panel', () => ({
  openRecallSidePanel: (...args: unknown[]) => openRecallSidePanel(...args)
}))

vi.mock('@/infrastructure/settings/user-settings-service', () => ({
  getUserSettings: () => getUserSettingsMock()
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

describe('showVoiceRecallNotification', () => {
  beforeEach(async () => {
    createMock.mockReset()
    clearMock.mockReset()
    onClickedAddListener.mockClear()
    openRecallSidePanel.mockReset()
    openRecallSidePanel.mockResolvedValue(undefined)
    sessionGet.mockReset()
    sessionGet.mockResolvedValue({})
    sessionSet.mockReset()
    sessionSet.mockResolvedValue(undefined)
    sessionRemove.mockReset()
    sessionRemove.mockResolvedValue(undefined)
    tabsGet.mockReset()
    tabsUpdate.mockReset()
    windowsUpdate.mockReset()
    getUserSettingsMock.mockReset()
    getUserSettingsMock.mockResolvedValue({ voiceResultNotificationEnabled: true })
    vi.resetModules()
    const { resetVoiceRecallNotificationListenersForTests } =
      await import('@/infrastructure/browser/voice-recall-notification')
    await resetVoiceRecallNotificationListenersForTests()
  })

  it('P2-06：静音时跳过结果通知；bypassResultMute 仍发麦授权引导', async () => {
    getUserSettingsMock.mockResolvedValue({ voiceResultNotificationEnabled: false })
    createMock.mockResolvedValue(undefined)
    const { showVoiceRecallNotification } =
      await import('@/infrastructure/browser/voice-recall-notification')
    await expect(showVoiceRecallNotification({ title: 'T', message: 'result' })).resolves.toBe(
      false
    )
    expect(createMock).not.toHaveBeenCalled()
    await expect(
      showVoiceRecallNotification({
        title: 'T',
        message: 'mic grant',
        openSidePanelOnClick: true,
        bypassResultMute: true
      })
    ).resolves.toBe(true)
    expect(createMock).toHaveBeenCalledTimes(1)
  })

  it('通知失败不影响调用方（返回 false、不抛）', async () => {
    createMock.mockRejectedValueOnce(new Error('quota'))
    const { showVoiceRecallNotification } =
      await import('@/infrastructure/browser/voice-recall-notification')
    await expect(showVoiceRecallNotification({ title: 'T', message: 'M', tabId: 3 })).resolves.toBe(
      false
    )
  })

  it('发送成功返回 true；handoff id 含 panel- 前缀', async () => {
    createMock.mockResolvedValueOnce(undefined)
    const { showVoiceRecallNotification } =
      await import('@/infrastructure/browser/voice-recall-notification')
    await expect(
      showVoiceRecallNotification({
        title: 'Opened',
        message: 'Heard: hi',
        openSidePanelOnClick: true
      })
    ).resolves.toBe(true)
    expect(createMock).toHaveBeenCalled()
    const createdId = createMock.mock.calls[0]?.[0] as string
    expect(createdId).toMatch(/^yiveno-voice-recall-panel-/)
    expect(sessionSet).toHaveBeenCalled()
  })

  it('静音开关关时不创建系统通知', async () => {
    getUserSettingsMock.mockResolvedValueOnce({ voiceResultNotificationEnabled: false })
    const { showVoiceRecallNotification } =
      await import('@/infrastructure/browser/voice-recall-notification')
    await expect(
      showVoiceRecallNotification({ title: 'Opened', message: 'Heard: hi' })
    ).resolves.toBe(false)
    expect(createMock).not.toHaveBeenCalled()
  })

  it('handoff 通知点击：从 id 同步解析并调 openRecallSidePanel（不先 await session）', async () => {
    createMock.mockResolvedValueOnce(undefined)
    clearMock.mockResolvedValueOnce(undefined)
    const { showVoiceRecallNotification } =
      await import('@/infrastructure/browser/voice-recall-notification')
    await showVoiceRecallNotification({
      title: 'Yiveno',
      message: 'candidates ready',
      openSidePanelOnClick: true
    })

    expect(onClickedAddListener).toHaveBeenCalledTimes(1)
    const listener = onClickedAddListener.mock.calls[0]?.[0] as (id: string) => void
    const createdId = createMock.mock.calls[0]?.[0] as string
    listener(createdId)

    expect(openRecallSidePanel).toHaveBeenCalledTimes(1)
    expect(tabsGet).not.toHaveBeenCalled()
  })

  it('tab 通知点击：从 id 解析 tabId 并聚焦', async () => {
    createMock.mockResolvedValueOnce(undefined)
    clearMock.mockResolvedValueOnce(undefined)
    tabsGet.mockResolvedValueOnce({ id: 9, windowId: 1 })
    tabsUpdate.mockResolvedValueOnce(undefined)
    windowsUpdate.mockResolvedValueOnce(undefined)
    const { showVoiceRecallNotification } =
      await import('@/infrastructure/browser/voice-recall-notification')
    await showVoiceRecallNotification({
      title: 'Opened',
      message: 'Heard: hi',
      tabId: 9
    })

    const createdId = createMock.mock.calls[0]?.[0] as string
    expect(createdId).toMatch(/^yiveno-voice-recall-tab-9-/)
    const listener = onClickedAddListener.mock.calls[0]?.[0] as (id: string) => void
    listener(createdId)

    await vi.waitFor(() => {
      expect(tabsGet).toHaveBeenCalledWith(9)
    })
    expect(openRecallSidePanel).not.toHaveBeenCalled()
  })

  it('parseVoiceRecallNotificationClickAction：panel / tab / 无关 id', async () => {
    const { parseVoiceRecallNotificationClickAction } =
      await import('@/infrastructure/browser/voice-recall-notification')
    expect(parseVoiceRecallNotificationClickAction('yiveno-voice-recall-panel-1')).toEqual({
      kind: 'open_side_panel'
    })
    expect(parseVoiceRecallNotificationClickAction('yiveno-voice-recall-tab-42-99')).toEqual({
      kind: 'tab',
      tabId: 42
    })
    expect(parseVoiceRecallNotificationClickAction('other')).toBeNull()
  })
})
