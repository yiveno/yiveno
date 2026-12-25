import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createBookmarkMemoryItem } from '@/core/memory/create-memory-item'
import { RECALL_TOP_PICK_MIN_SCORE } from '@/core/recall/keyword-filter-weights'
import { RECALL_AUTO_OPEN_MIN_GAP } from '@/core/recall/recall-auto-open'
import type { RecallMatch, RecallResult } from '@/core/recall/recall-result'

const recordOpenConfirmOutcomePair = vi.fn()
const recordMemoryOpen = vi.fn()
const navigateTabToUrl = vi.fn()
const openRecallSidePanel = vi.fn()
const showVoiceRecallNotification = vi.fn()
const showVoiceRecallPageOrNotify = vi.fn()
const writeVoiceRecallHandoff = vi.fn()
const getUserSettings = vi.fn()
const recallWithClue = vi.fn()
const ensureOffscreenDocumentForUserMedia = vi.fn()
const closeOffscreenDocumentIfPresent = vi.fn()
const getVoiceCommandCacheSnapshot = vi.fn()
const loadVoiceCommandCache = vi.fn()
const patchVoiceCommandCacheMicGranted = vi.fn()
const writeVoiceMicGranted = vi.fn()

vi.mock('@/application/recall/record-open-confirm-outcome', () => ({
  recordOpenConfirmOutcomePair: (...args: unknown[]) => recordOpenConfirmOutcomePair(...args)
}))

vi.mock('@/application/memory/record-memory-open', () => ({
  recordMemoryOpen: (...args: unknown[]) => recordMemoryOpen(...args)
}))

vi.mock('@/infrastructure/browser/navigate-tab', () => ({
  navigateTabToUrl: (...args: unknown[]) => navigateTabToUrl(...args)
}))

vi.mock('@/infrastructure/browser/side-panel', () => ({
  openRecallSidePanel: (...args: unknown[]) => openRecallSidePanel(...args)
}))

vi.mock('@/infrastructure/browser/voice-recall-notification', () => ({
  showVoiceRecallNotification: (...args: unknown[]) => showVoiceRecallNotification(...args)
}))

vi.mock('@/infrastructure/browser/voice-recall-page-feedback', () => ({
  showVoiceRecallPageOrNotify: (...args: unknown[]) => showVoiceRecallPageOrNotify(...args)
}))

vi.mock('@/infrastructure/storage/voice-recall-handoff-storage', () => ({
  writeVoiceRecallHandoff: (...args: unknown[]) => writeVoiceRecallHandoff(...args)
}))

vi.mock('@/infrastructure/storage/voice-mic-granted-storage', () => ({
  writeVoiceMicGranted: (...args: unknown[]) => writeVoiceMicGranted(...args)
}))

vi.mock('@/infrastructure/browser/voice-command-cache', () => ({
  getVoiceCommandCacheSnapshot: (...args: unknown[]) => getVoiceCommandCacheSnapshot(...args),
  loadVoiceCommandCache: (...args: unknown[]) => loadVoiceCommandCache(...args),
  patchVoiceCommandCacheMicGranted: (...args: unknown[]) =>
    patchVoiceCommandCacheMicGranted(...args)
}))

vi.mock('@/infrastructure/settings/user-settings-service', () => ({
  getUserSettings: (...args: unknown[]) => getUserSettings(...args)
}))

vi.mock('@/application/recall/recall-service', () => ({
  recallService: {
    recallWithClue: (...args: unknown[]) => recallWithClue(...args)
  }
}))

vi.mock('@/infrastructure/browser/ensure-offscreen-document', () => ({
  ensureOffscreenDocumentForUserMedia: (...args: unknown[]) =>
    ensureOffscreenDocumentForUserMedia(...args),
  closeOffscreenDocumentIfPresent: (...args: unknown[]) => closeOffscreenDocumentIfPresent(...args)
}))

vi.mock('@/infrastructure/logging/logger', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}))

const OWNER = '11111111-1111-4111-8111-111111111111'
const PROFILE = '22222222-2222-4222-8222-222222222222'

function bookmarkMatch(title: string, url: string, score: number): RecallMatch {
  const item = createBookmarkMemoryItem({
    ownerId: OWNER,
    sourceLocalProfileId: PROFILE,
    payload: { title, url },
    clues: {}
  })
  return { item, score, matchedFields: ['title'] }
}

function topPickResult(overrides?: Partial<RecallResult>): RecallResult {
  return {
    outcome: 'top_pick',
    topPick: bookmarkMatch(
      'Retention',
      'https://example.com/retention',
      RECALL_TOP_PICK_MIN_SCORE + 20
    ),
    alsoPossible: [],
    totalRankedCount: 1,
    clue: 'retention notes',
    ...overrides
  }
}

describe('voice-recall-open 信度门 + 学习信号', () => {
  beforeEach(async () => {
    vi.clearAllMocks()
    vi.stubGlobal('chrome', {
      runtime: {
        getURL: (path: string) => `chrome-extension://id/${path}`,
        sendMessage: vi.fn()
      },
      windows: {
        getLastFocused: vi.fn().mockResolvedValue({ id: 1 })
      },
      i18n: {
        getMessage: (key: string, subs?: string | string[]) => {
          if (key === 'voice_recall_notification_opened_body') {
            return `Heard: ${Array.isArray(subs) ? subs[0] : subs}`
          }
          if (key === 'voice_recall_notification_no_match') {
            return 'no match'
          }
          if (key === 'voice_recall_notification_unclear') {
            return 'unclear'
          }
          if (key === 'voice_recall_notification_mic_grant_guide') {
            return 'mic guide'
          }
          if (key === 'voice_recall_notification_candidates_ready') {
            return 'candidates ready'
          }
          if (key === 'voice_recall_notification_recall_failed') {
            return 'recall failed'
          }
          if (key === 'voice_recall_notification_listening') {
            return 'listening'
          }
          if (key === 'voice_recall_notification_cancelled') {
            return 'cancelled'
          }
          if (key === 'app_name') {
            return 'Yiveno'
          }
          return key
        },
        getUILanguage: () => 'en-US'
      }
    })
    getUserSettings.mockResolvedValue({
      voiceRecallOpenEnabled: true,
      uiLocalePreference: 'system'
    })
    getVoiceCommandCacheSnapshot.mockReturnValue({
      ready: true,
      voiceRecallOpenEnabled: true,
      micGranted: true
    })
    loadVoiceCommandCache.mockResolvedValue(undefined)
    recordMemoryOpen.mockResolvedValue({ ok: true })
    writeVoiceRecallHandoff.mockResolvedValue(undefined)
    writeVoiceMicGranted.mockResolvedValue(undefined)
    openRecallSidePanel.mockResolvedValue(undefined)
    showVoiceRecallNotification.mockResolvedValue(true)
    showVoiceRecallPageOrNotify.mockResolvedValue('banner')
    navigateTabToUrl.mockResolvedValue({ id: 42 })
    ensureOffscreenDocumentForUserMedia.mockResolvedValue(true)
    closeOffscreenDocumentIfPresent.mockResolvedValue(undefined)
    const { resetVoiceShortcutSessionPhaseForTests } =
      await import('@/application/recall/voice-recall-open')
    resetVoiceShortcutSessionPhaseForTests()
  })

  it('pickVoiceRecallOpenCandidate：仅 topPick；alsoPossible 不冒充', async () => {
    const { pickVoiceRecallOpenCandidate } = await import('@/application/recall/voice-recall-open')
    const top = bookmarkMatch('A', 'https://a.example', 50)
    const also = bookmarkMatch('B', 'https://b.example', 40)
    expect(
      pickVoiceRecallOpenCandidate(topPickResult({ topPick: top, alsoPossible: [also] }))
    ).toBe(top)
    expect(
      pickVoiceRecallOpenCandidate({
        outcome: 'need_a_clue',
        topPick: null,
        alsoPossible: [also],
        totalRankedCount: 1,
        clue: 'x'
      })
    ).toBeNull()
    expect(
      pickVoiceRecallOpenCandidate({
        outcome: 'no_match',
        topPick: null,
        alsoPossible: [],
        totalRankedCount: 0,
        clue: 'x'
      })
    ).toBeNull()
  })

  it('自动打开成功：不写 open_confirm；导航成功后写一次 memory open', async () => {
    const { autoOpenRecallCandidate, pickVoiceRecallOpenCandidate } =
      await import('@/application/recall/voice-recall-open')
    const result = topPickResult()
    const candidate = pickVoiceRecallOpenCandidate(result)!
    const out = await autoOpenRecallCandidate(candidate, 'retention notes')
    expect(out.opened).toBe(true)
    expect(recordOpenConfirmOutcomePair).not.toHaveBeenCalled()
    expect(recordMemoryOpen).toHaveBeenCalledTimes(1)
    expect(recordMemoryOpen).toHaveBeenCalledWith({ id: candidate.item.id })
    expect(navigateTabToUrl).toHaveBeenCalledWith(
      'https://example.com/retention',
      'newForegroundTab'
    )
    expect(showVoiceRecallNotification).toHaveBeenCalled()
  })

  it(`分差 ${RECALL_AUTO_OPEN_MIN_GAP - 1}：不过门，交接不强开`, async () => {
    const top = bookmarkMatch(
      'A',
      'https://a.example/gap9',
      RECALL_TOP_PICK_MIN_SCORE + (RECALL_AUTO_OPEN_MIN_GAP - 1)
    )
    const second = bookmarkMatch('B', 'https://b.example', RECALL_TOP_PICK_MIN_SCORE)
    vi.mocked(chrome.runtime.sendMessage).mockImplementationOnce(async () => ({
      ok: true,
      transcript: 'gap nine',
      path: 'offscreen'
    }))
    recallWithClue.mockResolvedValueOnce(
      topPickResult({
        topPick: top,
        alsoPossible: [second],
        totalRankedCount: 2,
        clue: 'gap nine'
      })
    )

    const { handleVoiceRecallOpenCommand } = await import('@/application/recall/voice-recall-open')
    await handleVoiceRecallOpenCommand()

    expect(navigateTabToUrl).not.toHaveBeenCalled()
    expect(recordMemoryOpen).not.toHaveBeenCalled()
    expect(writeVoiceRecallHandoff).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'show_result', clue: 'gap nine' })
    )
    expect(showVoiceRecallPageOrNotify).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'A',
        message: 'candidates ready',
        openSidePanelOnClick: true
      })
    )
  })

  it('不过门通知标题含 top1 截断；点击映射为开面板（非开原页）', async () => {
    const longTitle = `LongTitle${'x'.repeat(120)}`
    const top = bookmarkMatch(
      longTitle,
      'https://a.example/long',
      RECALL_TOP_PICK_MIN_SCORE + (RECALL_AUTO_OPEN_MIN_GAP - 1)
    )
    const second = bookmarkMatch('B', 'https://b.example', RECALL_TOP_PICK_MIN_SCORE)
    vi.mocked(chrome.runtime.sendMessage).mockImplementationOnce(async () => ({
      ok: true,
      transcript: 'long title glance',
      path: 'offscreen'
    }))
    recallWithClue.mockResolvedValueOnce(
      topPickResult({
        topPick: top,
        alsoPossible: [second],
        totalRankedCount: 2,
        clue: 'long title glance'
      })
    )

    const { handleVoiceRecallOpenCommand } = await import('@/application/recall/voice-recall-open')
    await handleVoiceRecallOpenCommand()

    expect(navigateTabToUrl).not.toHaveBeenCalled()
    const feedback = showVoiceRecallPageOrNotify.mock.calls.find(
      call => (call[0] as { message?: string }).message === 'candidates ready'
    )?.[0] as { title: string; openSidePanelOnClick?: boolean }
    expect(feedback.openSidePanelOnClick).toBe(true)
    expect(feedback.title.length).toBeLessThanOrEqual(80)
    expect(feedback.title.endsWith('…')).toBe(true)
    expect(feedback.title.startsWith('LongTitle')).toBe(true)
  })

  it('低分 topPick：不过门，交接', async () => {
    const low = bookmarkMatch('Low', 'https://low.example', RECALL_TOP_PICK_MIN_SCORE - 20)
    vi.mocked(chrome.runtime.sendMessage).mockImplementationOnce(async () => ({
      ok: true,
      transcript: 'low score',
      path: 'offscreen'
    }))
    recallWithClue.mockResolvedValueOnce(
      topPickResult({
        outcome: 'need_a_clue',
        topPick: low,
        alsoPossible: [],
        totalRankedCount: 1,
        clue: 'low score'
      })
    )

    const { handleVoiceRecallOpenCommand } = await import('@/application/recall/voice-recall-open')
    await handleVoiceRecallOpenCommand()

    expect(navigateTabToUrl).not.toHaveBeenCalled()
    expect(writeVoiceRecallHandoff).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'show_result', clue: 'low score' })
    )
  })

  it('仅 alsoPossible：不强开，交接', async () => {
    const first = bookmarkMatch('Only', 'https://only.example', 12)
    vi.mocked(chrome.runtime.sendMessage).mockImplementationOnce(async () => ({
      ok: true,
      transcript: 'only also',
      path: 'offscreen'
    }))
    recallWithClue.mockResolvedValueOnce({
      outcome: 'need_a_clue',
      topPick: null,
      alsoPossible: [first],
      totalRankedCount: 1,
      clue: 'only also'
    } satisfies RecallResult)

    const { handleVoiceRecallOpenCommand } = await import('@/application/recall/voice-recall-open')
    await handleVoiceRecallOpenCommand()

    expect(navigateTabToUrl).not.toHaveBeenCalled()
    expect(writeVoiceRecallHandoff).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'show_result', clue: 'only also' })
    )
  })

  it('过门 top_pick：自动打开', async () => {
    vi.mocked(chrome.runtime.sendMessage).mockImplementationOnce(async () => ({
      ok: true,
      transcript: 'retention notes',
      path: 'offscreen'
    }))
    const result = topPickResult()
    recallWithClue.mockResolvedValueOnce(result)

    const { handleVoiceRecallOpenCommand } = await import('@/application/recall/voice-recall-open')
    await handleVoiceRecallOpenCommand()

    expect(navigateTabToUrl).toHaveBeenCalledWith(
      'https://example.com/retention',
      'newForegroundTab'
    )
    expect(recordMemoryOpen).toHaveBeenCalledWith({ id: result.topPick!.item.id })
    expect(recordOpenConfirmOutcomePair).not.toHaveBeenCalled()
  })

  it('零候选：写 handoff（restoreComposerClue）+ no_match 反馈，不打开', async () => {
    vi.mocked(chrome.runtime.sendMessage).mockImplementationOnce(async () => ({
      ok: true,
      transcript: 'zzzz nothing',
      path: 'offscreen'
    }))
    recallWithClue.mockResolvedValueOnce({
      outcome: 'no_match',
      topPick: null,
      alsoPossible: [],
      totalRankedCount: 0,
      clue: 'zzzz nothing'
    } satisfies RecallResult)

    const { handleVoiceRecallOpenCommand, isVoiceRecallEmptyNoMatch } =
      await import('@/application/recall/voice-recall-open')
    expect(
      isVoiceRecallEmptyNoMatch({
        outcome: 'no_match',
        topPick: null,
        alsoPossible: [],
        totalRankedCount: 0,
        clue: 'x'
      })
    ).toBe(true)

    await handleVoiceRecallOpenCommand()

    expect(showVoiceRecallPageOrNotify).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'no match', openSidePanelOnClick: true })
    )
    expect(navigateTabToUrl).not.toHaveBeenCalled()
    expect(writeVoiceRecallHandoff).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'show_result',
        clue: 'zzzz nothing',
        restoreComposerClue: true
      })
    )
    expect(openRecallSidePanel).not.toHaveBeenCalled()
  })

  it('Recall 失败：写 restore_clue 保留转写；文案用 recall_failed 非 unclear', async () => {
    vi.mocked(chrome.runtime.sendMessage).mockImplementationOnce(async () => ({
      ok: true,
      transcript: 'keep this clue',
      path: 'offscreen'
    }))
    recallWithClue.mockRejectedValueOnce(new Error('boom'))

    const { handleVoiceRecallOpenCommand } = await import('@/application/recall/voice-recall-open')
    await handleVoiceRecallOpenCommand()

    expect(writeVoiceRecallHandoff).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'restore_clue',
        clue: 'keep this clue',
        ownerWindowId: 1,
        ownerSessionId: expect.any(Number)
      })
    )
    expect(showVoiceRecallPageOrNotify).toHaveBeenCalledWith(
      expect.objectContaining({
        message: 'recall failed',
        openSidePanelOnClick: true
      })
    )
    expect(navigateTabToUrl).not.toHaveBeenCalled()
  })

  it('自动打开导航失败：不写 open_confirm / memory open；交接反馈不开面板', async () => {
    vi.mocked(chrome.runtime.sendMessage).mockImplementationOnce(async () => ({
      ok: true,
      transcript: 'retention notes',
      path: 'offscreen'
    }))
    recallWithClue.mockResolvedValueOnce(topPickResult())
    navigateTabToUrl.mockRejectedValueOnce(new Error('NAVIGATE_URL_INVALID'))

    const { handleVoiceRecallOpenCommand } = await import('@/application/recall/voice-recall-open')
    await handleVoiceRecallOpenCommand()

    expect(recordOpenConfirmOutcomePair).not.toHaveBeenCalled()
    expect(recordMemoryOpen).not.toHaveBeenCalled()
    expect(showVoiceRecallNotification).not.toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining('Heard:')
      })
    )
    expect(writeVoiceRecallHandoff).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'show_result', clue: 'retention notes' })
    )
    expect(showVoiceRecallPageOrNotify).toHaveBeenCalledWith(
      expect.objectContaining({
        title: 'Retention',
        message: 'candidates ready',
        openSidePanelOnClick: true
      })
    )
    expect(openRecallSidePanel).not.toHaveBeenCalled()
  })

  it('缓存 micGranted=false：同步开面板并写 start_dictation，不调 offscreen', async () => {
    getVoiceCommandCacheSnapshot.mockReturnValue({
      ready: true,
      voiceRecallOpenEnabled: true,
      micGranted: false
    })
    let openCalledBeforeHandoff = false
    openRecallSidePanel.mockImplementation(() => {
      openCalledBeforeHandoff = writeVoiceRecallHandoff.mock.calls.length === 0
      return Promise.resolve()
    })

    const { handleVoiceRecallOpenCommand } = await import('@/application/recall/voice-recall-open')
    await handleVoiceRecallOpenCommand()

    expect(openCalledBeforeHandoff).toBe(true)
    expect(openRecallSidePanel).toHaveBeenCalled()
    expect(writeVoiceRecallHandoff).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'start_dictation',
        ownerWindowId: 1
      })
    )
    expect(ensureOffscreenDocumentForUserMedia).not.toHaveBeenCalled()
    expect(chrome.runtime.sendMessage).not.toHaveBeenCalled()
  })

  it('语音快捷键已关：忽略', async () => {
    getVoiceCommandCacheSnapshot.mockReturnValue({
      ready: true,
      voiceRecallOpenEnabled: false,
      micGranted: true
    })

    const { handleVoiceRecallOpenCommand } = await import('@/application/recall/voice-recall-open')
    await handleVoiceRecallOpenCommand()

    expect(ensureOffscreenDocumentForUserMedia).not.toHaveBeenCalled()
    expect(openRecallSidePanel).not.toHaveBeenCalled()
  })

  it('启动即时反馈：offscreen 听写前发 listening', async () => {
    let resolveDictation: ((value: unknown) => void) | undefined
    vi.mocked(chrome.runtime.sendMessage).mockImplementation(
      () =>
        new Promise(resolve => {
          resolveDictation = resolve
        })
    )
    recallWithClue.mockResolvedValue(topPickResult())

    const { handleVoiceRecallOpenCommand } = await import('@/application/recall/voice-recall-open')
    const run = handleVoiceRecallOpenCommand()

    // listening 反馈在第一个 await（getUserSettings）之前同步发出
    expect(showVoiceRecallPageOrNotify).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'listening' })
    )

    // 等 RUN_SPEECH_DICTATION 挂上后再放行（resolveSpeechLang 之后）
    await vi.waitFor(() => {
      expect(resolveDictation).toBeTypeOf('function')
    })
    resolveDictation!({ ok: true, transcript: 'done', path: 'offscreen' })
    await run
    expect(closeOffscreenDocumentIfPresent).toHaveBeenCalled()
  })

  it('重入：听写中再按 → 取消反馈 + CANCEL 消息，不叠开', async () => {
    let resolveDictation: ((value: unknown) => void) | undefined
    vi.mocked(chrome.runtime.sendMessage).mockImplementation((message: unknown) => {
      const record = message as { type?: string }
      if (record.type === 'RUN_SPEECH_DICTATION') {
        return new Promise(resolve => {
          resolveDictation = resolve
        })
      }
      if (record.type === 'CANCEL_SPEECH_DICTATION') {
        resolveDictation?.({ ok: false, error: 'cancelled' })
        return Promise.resolve({ ok: true, cancelled: true })
      }
      return Promise.resolve({ ok: true })
    })

    const { handleVoiceRecallOpenCommand, getVoiceShortcutSessionPhaseForTests } =
      await import('@/application/recall/voice-recall-open')

    const first = handleVoiceRecallOpenCommand()
    expect(getVoiceShortcutSessionPhaseForTests()).toBe('listening')
    expect(showVoiceRecallPageOrNotify).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'listening' })
    )

    await vi.waitFor(() => {
      expect(resolveDictation).toBeTypeOf('function')
    })

    await handleVoiceRecallOpenCommand()
    expect(showVoiceRecallPageOrNotify).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'cancelled' })
    )
    expect(chrome.runtime.sendMessage).toHaveBeenCalledWith({
      scope: 'offscreen',
      type: 'CANCEL_SPEECH_DICTATION'
    })

    await first
    expect(getVoiceShortcutSessionPhaseForTests()).toBe('idle')
    expect(recallWithClue).not.toHaveBeenCalled()
  })

  describe('P0-22 取消竞态 · session 世代', () => {
    it('启动窗口取消：ensureOffscreen 未建 activeAbort 时再按 → 零 Recall / 零开页 / 零 handoff', async () => {
      let resolveOffscreen: ((value: boolean) => void) | undefined
      ensureOffscreenDocumentForUserMedia.mockImplementation(
        () =>
          new Promise<boolean>(resolve => {
            resolveOffscreen = resolve
          })
      )
      // 若世代未失效，放行后会听写成功并进入 Recall——用于证明取消必须拦住
      vi.mocked(chrome.runtime.sendMessage).mockImplementation((message: unknown) => {
        const record = message as { type?: string }
        if (record.type === 'RUN_SPEECH_DICTATION') {
          return Promise.resolve({ ok: true, transcript: 'should not recall', path: 'offscreen' })
        }
        if (record.type === 'CANCEL_SPEECH_DICTATION') {
          return Promise.resolve({ ok: true, cancelled: true })
        }
        return Promise.resolve({ ok: true })
      })
      recallWithClue.mockResolvedValue(topPickResult())

      const { handleVoiceRecallOpenCommand, getVoiceShortcutSessionPhaseForTests } =
        await import('@/application/recall/voice-recall-open')

      const first = handleVoiceRecallOpenCommand()
      expect(getVoiceShortcutSessionPhaseForTests()).toBe('listening')

      await vi.waitFor(() => {
        expect(resolveOffscreen).toBeTypeOf('function')
      })

      // 启动窗口：尚无 RUN_SPEECH_DICTATION / activeAbort
      await handleVoiceRecallOpenCommand()
      expect(showVoiceRecallPageOrNotify).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'cancelled' })
      )

      resolveOffscreen!(true)
      await first

      expect(chrome.runtime.sendMessage).not.toHaveBeenCalledWith(
        expect.objectContaining({ type: 'RUN_SPEECH_DICTATION' })
      )
      expect(recallWithClue).not.toHaveBeenCalled()
      expect(navigateTabToUrl).not.toHaveBeenCalled()
      expect(writeVoiceRecallHandoff).not.toHaveBeenCalled()
      expect(recordMemoryOpen).not.toHaveBeenCalled()
      expect(getVoiceShortcutSessionPhaseForTests()).toBe('idle')
    })

    it('Recall 阶段取消：慢 recallWithClue 期间再按 → 零开页 / 零 handoff / 零 memoryOpen', async () => {
      let resolveDictation: ((value: unknown) => void) | undefined
      let resolveRecall: ((value: RecallResult) => void) | undefined
      vi.mocked(chrome.runtime.sendMessage).mockImplementation((message: unknown) => {
        const record = message as { type?: string }
        if (record.type === 'RUN_SPEECH_DICTATION') {
          return new Promise(resolve => {
            resolveDictation = resolve
          })
        }
        if (record.type === 'CANCEL_SPEECH_DICTATION') {
          return Promise.resolve({ ok: true, cancelled: true })
        }
        return Promise.resolve({ ok: true })
      })
      recallWithClue.mockImplementation(
        () =>
          new Promise<RecallResult>(resolve => {
            resolveRecall = resolve
          })
      )

      const { handleVoiceRecallOpenCommand, getVoiceShortcutSessionPhaseForTests } =
        await import('@/application/recall/voice-recall-open')

      const first = handleVoiceRecallOpenCommand()
      await vi.waitFor(() => {
        expect(resolveDictation).toBeTypeOf('function')
      })
      resolveDictation!({ ok: true, transcript: 'retention notes', path: 'offscreen' })

      await vi.waitFor(() => {
        expect(resolveRecall).toBeTypeOf('function')
      })
      expect(getVoiceShortcutSessionPhaseForTests()).toBe('listening')

      await handleVoiceRecallOpenCommand()
      expect(showVoiceRecallPageOrNotify).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'cancelled' })
      )

      resolveRecall!(topPickResult())
      await first

      expect(navigateTabToUrl).not.toHaveBeenCalled()
      expect(writeVoiceRecallHandoff).not.toHaveBeenCalled()
      expect(recordMemoryOpen).not.toHaveBeenCalled()
      expect(getVoiceShortcutSessionPhaseForTests()).toBe('idle')
    })

    it('冷启动 cache 未就绪双击：只保留一会话；取消后零 Recall / 零开页 / 零 handoff', async () => {
      let resolveLoad: (() => void) | undefined
      getVoiceCommandCacheSnapshot.mockReturnValue({
        ready: false,
        voiceRecallOpenEnabled: true,
        micGranted: true
      })
      loadVoiceCommandCache.mockImplementation(
        () =>
          new Promise<void>(resolve => {
            resolveLoad = resolve
          })
      )

      const { handleVoiceRecallOpenCommand, getVoiceShortcutSessionPhaseForTests } =
        await import('@/application/recall/voice-recall-open')

      const first = handleVoiceRecallOpenCommand()
      expect(getVoiceShortcutSessionPhaseForTests()).toBe('listening')

      await vi.waitFor(() => {
        expect(resolveLoad).toBeTypeOf('function')
      })

      // 并发第二击：取消第一会话（单槽世代）
      await handleVoiceRecallOpenCommand()
      expect(showVoiceRecallPageOrNotify).toHaveBeenCalledWith(
        expect.objectContaining({ message: 'cancelled' })
      )

      getVoiceCommandCacheSnapshot.mockReturnValue({
        ready: true,
        voiceRecallOpenEnabled: true,
        micGranted: true
      })
      resolveLoad!()
      await first

      expect(recallWithClue).not.toHaveBeenCalled()
      expect(ensureOffscreenDocumentForUserMedia).not.toHaveBeenCalled()
      expect(navigateTabToUrl).not.toHaveBeenCalled()
      expect(writeVoiceRecallHandoff).not.toHaveBeenCalled()
      expect(recordMemoryOpen).not.toHaveBeenCalled()
      expect(getVoiceShortcutSessionPhaseForTests()).toBe('idle')
    })
  })
})
