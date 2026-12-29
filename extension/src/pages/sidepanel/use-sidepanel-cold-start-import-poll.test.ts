/**
 * 书签导入 / 冷启动状态轮询：单飞、退避、终态停、probe 去重。
 * 断言：终态不启轮询、completed 签名去重、running 正常、ingest 关不变；
 * 未 resolve 时不堆叠；失败指数退避；stop 后旧响应失效。
 */
import { effectScope, ref, type EffectScope } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  CHROME_BOOKMARK_IMPORT_STORAGE_KEY,
  type ChromeBookmarkImportState
} from '@/core/memory/chrome-bookmark-import-state'
import type { ColdStartPipelineState } from '@/core/memory/cold-start-pipeline-state'
import { DEFAULT_USER_SETTINGS, USER_SETTINGS_STORAGE_KEY } from '@/core/settings/user-settings'
import {
  COLD_START_POLL_INTERVAL_MS,
  CHROME_BOOKMARK_IMPORT_POLL_INTERVAL_MS,
  getStatusPollDelayMs,
  useSidepanelColdStart,
  type UseSidepanelColdStartResult
} from './use-sidepanel-cold-start'

const listMemoryItemsMock = vi.hoisted(() => vi.fn())
const fetchUserSettingsMock = vi.hoisted(() => vi.fn())
const fetchBookmarkSyncStalenessMock = vi.hoisted(() => vi.fn())
const fetchChromeBookmarkImportStatusMock = vi.hoisted(() => vi.fn())
const fetchColdStartStatusMock = vi.hoisted(() => vi.fn())

vi.mock('@/infrastructure/messaging/background-client', () => ({
  listMemoryItems: (...args: unknown[]) => listMemoryItemsMock(...args),
  fetchUserSettings: (...args: unknown[]) => fetchUserSettingsMock(...args),
  fetchBookmarkSyncStaleness: (...args: unknown[]) => fetchBookmarkSyncStalenessMock(...args),
  fetchChromeBookmarkImportStatus: (...args: unknown[]) =>
    fetchChromeBookmarkImportStatusMock(...args),
  fetchColdStartStatus: (...args: unknown[]) => fetchColdStartStatusMock(...args)
}))

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string) => key,
  getUILanguage: () => 'en'
}))

vi.mock('@/ui/use-app-toast', () => ({
  showAppToast: vi.fn()
}))

vi.mock('@/infrastructure/browser/extension-tab', () => ({
  focusOrOpenSettingsTab: vi.fn(),
  hasOpenGettingStartedTab: vi.fn(async () => false)
}))

vi.mock('@/infrastructure/storage/cold-start-post-release-banner-storage', () => ({
  readColdStartPostReleaseBannerDismissedReadyAt: vi.fn(async () => null),
  writeColdStartPostReleaseBannerDismissedReadyAt: vi.fn(async () => undefined)
}))

vi.mock('@/infrastructure/storage/greeting-last-shown-storage', () => ({
  readGreetingLastShownKey: vi.fn(async () => null),
  writeGreetingLastShownKey: vi.fn(async () => undefined)
}))

const readFirstDataEncouragementShownMock = vi.hoisted(() => vi.fn(async () => false))
const markFirstDataEncouragementShownMock = vi.hoisted(() => vi.fn(async () => undefined))

vi.mock('@/infrastructure/storage/first-recall-onboarding-storage', () => ({
  consumeRecallPrefill: vi.fn(async () => null),
  EXCERPT_CAPTURE_COUNT_LOCAL_KEY: 'excerpt_capture_count',
  parseRecallPrefillStorageValue: vi.fn(),
  readExcerptCaptureCount: vi.fn(async () => 0),
  readFirstDataEncouragementShown: () => readFirstDataEncouragementShownMock(),
  markFirstDataEncouragementShown: () => markFirstDataEncouragementShownMock(),
  RECALL_PREFILL_SESSION_KEY: 'recall_prefill'
}))

function completedImport(partial?: Partial<ChromeBookmarkImportState>): ChromeBookmarkImportState {
  return {
    status: 'completed',
    importedCount: 12,
    totalCount: 12,
    completedAt: '2026-11-27T12:00:00.000Z',
    ...partial
  }
}

function runningImport(partial?: Partial<ChromeBookmarkImportState>): ChromeBookmarkImportState {
  return {
    status: 'running',
    importedCount: 3,
    totalCount: 12,
    startedAt: '2026-11-27T11:59:00.000Z',
    ...partial
  }
}

type Harness = {
  api: UseSidepanelColdStartResult
  scope: EffectScope
}

function mountColdStart(): Harness {
  const scope = effectScope()
  const api = scope.run(() =>
    useSidepanelColdStart({
      clue: ref(''),
      clueInputRef: ref(null),
      preferredName: ref(''),
      onAutoSubmitPrefill: () => undefined
    })
  )
  if (!api) {
    throw new Error('effectScope.run 未返回 cold-start api')
  }
  return { api, scope }
}

async function flushMicrotasks(times = 6): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await Promise.resolve()
  }
}

function deferred<T>(): {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
} {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function runningColdStart(partial?: Partial<ColdStartPipelineState>): ColdStartPipelineState {
  return {
    version: 1,
    status: 'running',
    stage: 'rules',
    importImportedCount: 0,
    rulesScanned: 1,
    rulesUpdated: 0,
    aiEmbedAttempted: 0,
    aiEmbedWritten: 0,
    aiLlmEnqueued: 0,
    ...partial
  }
}

describe('getStatusPollDelayMs', () => {
  it('失败 ≤0 用基准；否则指数退避封顶 5000', () => {
    expect(getStatusPollDelayMs(400, 0)).toBe(400)
    expect(getStatusPollDelayMs(400, 1)).toBe(800)
    expect(getStatusPollDelayMs(400, 2)).toBe(1600)
    expect(getStatusPollDelayMs(400, 3)).toBe(3200)
    expect(getStatusPollDelayMs(400, 4)).toBe(5000)
    expect(getStatusPollDelayMs(400, 5)).toBe(5000)
    expect(getStatusPollDelayMs(500, 1)).toBe(1000)
  })
})

describe('useSidepanelColdStart · 导入轮询 / probe 死循环', () => {
  let harness: Harness | null = null

  beforeEach(() => {
    vi.useFakeTimers()
    listMemoryItemsMock.mockReset()
    fetchUserSettingsMock.mockReset()
    fetchBookmarkSyncStalenessMock.mockReset()
    fetchChromeBookmarkImportStatusMock.mockReset()
    fetchColdStartStatusMock.mockReset()
    readFirstDataEncouragementShownMock.mockReset()
    markFirstDataEncouragementShownMock.mockReset()
    readFirstDataEncouragementShownMock.mockResolvedValue(false)
    markFirstDataEncouragementShownMock.mockResolvedValue(undefined)

    listMemoryItemsMock.mockResolvedValue({ ok: true, items: [], total: 1 })
    fetchBookmarkSyncStalenessMock.mockResolvedValue({ ok: true, unsyncedCount: 0 })
    fetchColdStartStatusMock.mockResolvedValue({
      ok: true,
      state: null,
      enrichmentBatch: null
    })
  })

  afterEach(() => {
    harness?.api.stopImportPolling()
    harness?.api.stopColdStartPolling()
    harness?.scope.stop()
    harness = null
    vi.useRealTimers()
  })

  it('probe 进行中再请求：结束后补跑一轮（session handoff 不得丢探）', async () => {
    const firstAll = deferred<{ ok: true; items: []; total: number }>()
    listMemoryItemsMock.mockImplementation((input?: { type?: string }) => {
      if (input?.type === 'bookmark') {
        return Promise.resolve({ ok: true, items: [], total: 0 })
      }
      // 第一次 all 挂起；补跑时再 resolve 非空
      if (listMemoryItemsMock.mock.calls.filter(c => c[0]?.type !== 'bookmark').length <= 1) {
        return firstAll.promise
      }
      return Promise.resolve({ ok: true, items: [{ id: '1' }], total: 1 })
    })
    fetchUserSettingsMock.mockResolvedValue({
      ok: true,
      settings: { ...DEFAULT_USER_SETTINGS, chromeBookmarkSyncEnabled: false }
    })
    fetchBookmarkSyncStalenessMock.mockResolvedValue({ ok: true, unsyncedCount: 0 })

    harness = mountColdStart()
    const first = harness.api.probeMemoryVault()
    await flushMicrotasks()
    expect(harness.api.vaultState.value).toBe('unknown')

    // 进行中再请求 → 排队，不得直接丢弃
    void harness.api.probeMemoryVault()
    firstAll.resolve({ ok: true, items: [], total: 0 })
    await first
    await flushMicrotasks(12)

    expect(harness.api.vaultState.value).toBe('ready')
    // all 列表至少两轮（首探 empty + 排队补探 ready）
    const allCalls = listMemoryItemsMock.mock.calls.filter(c => c[0]?.type !== 'bookmark')
    expect(allCalls.length).toBeGreaterThanOrEqual(2)
  })

  it('ingest 开 + import completed：probe 不启轮询，且不产生循环', async () => {
    fetchUserSettingsMock.mockResolvedValue({
      ok: true,
      settings: { ...DEFAULT_USER_SETTINGS, chromeBookmarkSyncEnabled: true }
    })
    fetchChromeBookmarkImportStatusMock.mockResolvedValue({
      ok: true,
      state: completedImport()
    })

    harness = mountColdStart()
    // 先走一轮轮询写入 completed，再反复 probe（模拟真机互重启前的状态）
    harness.api.startImportPolling()
    await flushMicrotasks()
    const afterFirstPoll = fetchChromeBookmarkImportStatusMock.mock.calls.length
    expect(afterFirstPoll).toBeGreaterThanOrEqual(1)
    expect(harness.api.importState.value?.status).toBe('completed')

    listMemoryItemsMock.mockClear()
    fetchUserSettingsMock.mockClear()
    fetchChromeBookmarkImportStatusMock.mockClear()

    for (let i = 0; i < 5; i += 1) {
      await harness.api.probeMemoryVault()
      await flushMicrotasks()
      await vi.advanceTimersByTimeAsync(2500)
      await flushMicrotasks()
    }

    // probe 在终态不得再启轮询 → 状态接口调用次数有界（不应随循环膨胀）
    expect(fetchChromeBookmarkImportStatusMock.mock.calls.length).toBe(0)
    // probe 自身会打 settings / list，但不得因 import 循环额外放大到数百次
    expect(fetchUserSettingsMock.mock.calls.length).toBeLessThanOrEqual(5)
    expect(listMemoryItemsMock.mock.calls.length).toBeLessThanOrEqual(10)
  })

  it('ingest 开 + import running：轮询启动，completed 后停且只 probe 一次', async () => {
    fetchUserSettingsMock.mockResolvedValue({
      ok: true,
      settings: { ...DEFAULT_USER_SETTINGS, chromeBookmarkSyncEnabled: true }
    })
    fetchChromeBookmarkImportStatusMock
      .mockResolvedValueOnce({ ok: true, state: runningImport() })
      .mockResolvedValueOnce({ ok: true, state: runningImport({ importedCount: 6 }) })
      .mockResolvedValue({ ok: true, state: completedImport() })

    harness = mountColdStart()
    // 先写入 running，使 probe 认为导入进行中
    harness.api.startImportPolling()
    await flushMicrotasks()
    expect(harness.api.importState.value?.status).toBe('running')

    const statusCallsAfterStart = fetchChromeBookmarkImportStatusMock.mock.calls.length
    expect(statusCallsAfterStart).toBeGreaterThanOrEqual(1)

    listMemoryItemsMock.mockClear()
    // 推进 interval，直到 completed
    await vi.advanceTimersByTimeAsync(500)
    await flushMicrotasks()
    await vi.advanceTimersByTimeAsync(500)
    await flushMicrotasks()
    // 再多跑几拍：同一 completed 不得反复 probe → 状态调用有界
    await vi.advanceTimersByTimeAsync(5000)
    await flushMicrotasks()

    expect(harness.api.importState.value?.status).toBe('completed')
    // completed 后 interval 已清，后续不应继续涨到「每秒数百」
    expect(fetchChromeBookmarkImportStatusMock.mock.calls.length).toBeLessThanOrEqual(6)
    // completed 签名变化只触发一次库探测（listMemoryItems 成对 all+bookmark）
    expect(listMemoryItemsMock.mock.calls.length).toBe(2)
  })

  it('ingest 关：probe 不启导入轮询', async () => {
    fetchUserSettingsMock.mockResolvedValue({
      ok: true,
      settings: { ...DEFAULT_USER_SETTINGS, chromeBookmarkSyncEnabled: false }
    })
    fetchChromeBookmarkImportStatusMock.mockResolvedValue({
      ok: true,
      state: runningImport()
    })

    harness = mountColdStart()
    // 即便缓存里曾有 running，ingest 关时 probe 也不该启轮询
    harness.api.importState.value = runningImport()
    await harness.api.probeMemoryVault()
    await flushMicrotasks()
    await vi.advanceTimersByTimeAsync(2000)
    await flushMicrotasks()

    expect(fetchChromeBookmarkImportStatusMock.mock.calls.length).toBe(0)
    expect(harness.api.bookmarkSyncEnabled.value).toBe(false)
  })

  it('导入：请求未 resolve 时推进不堆叠；resolve 后按 500ms 调度', async () => {
    fetchUserSettingsMock.mockResolvedValue({
      ok: true,
      settings: { ...DEFAULT_USER_SETTINGS, chromeBookmarkSyncEnabled: true }
    })
    const first = deferred<{ ok: true; state: ChromeBookmarkImportState }>()
    fetchChromeBookmarkImportStatusMock
      .mockReturnValueOnce(first.promise)
      .mockResolvedValue({ ok: true, state: runningImport({ importedCount: 4 }) })

    harness = mountColdStart()
    harness.api.startImportPolling()
    await flushMicrotasks()
    expect(fetchChromeBookmarkImportStatusMock).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(5000)
    await flushMicrotasks()
    expect(fetchChromeBookmarkImportStatusMock).toHaveBeenCalledTimes(1)

    first.resolve({ ok: true, state: runningImport() })
    await flushMicrotasks()
    expect(harness.api.importState.value?.status).toBe('running')

    await vi.advanceTimersByTimeAsync(CHROME_BOOKMARK_IMPORT_POLL_INTERVAL_MS - 1)
    await flushMicrotasks()
    expect(fetchChromeBookmarkImportStatusMock).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1)
    await flushMicrotasks()
    expect(fetchChromeBookmarkImportStatusMock).toHaveBeenCalledTimes(2)
  })

  it('导入：completed 后停止且同一快照只 probe 一次', async () => {
    fetchUserSettingsMock.mockResolvedValue({
      ok: true,
      settings: { ...DEFAULT_USER_SETTINGS, chromeBookmarkSyncEnabled: true }
    })
    fetchChromeBookmarkImportStatusMock
      .mockResolvedValueOnce({ ok: true, state: runningImport() })
      .mockResolvedValue({ ok: true, state: completedImport() })

    harness = mountColdStart()
    harness.api.startImportPolling()
    await flushMicrotasks()
    expect(harness.api.importState.value?.status).toBe('running')

    listMemoryItemsMock.mockClear()
    await vi.advanceTimersByTimeAsync(CHROME_BOOKMARK_IMPORT_POLL_INTERVAL_MS)
    await flushMicrotasks()
    expect(harness.api.importState.value?.status).toBe('completed')
    expect(listMemoryItemsMock.mock.calls.length).toBe(2)

    const callsAtCompleted = fetchChromeBookmarkImportStatusMock.mock.calls.length
    await vi.advanceTimersByTimeAsync(5000)
    await flushMicrotasks()
    expect(fetchChromeBookmarkImportStatusMock.mock.calls.length).toBe(callsAtCompleted)
    expect(listMemoryItemsMock.mock.calls.length).toBe(2)
  })

  it('已开 Panel：CHROME_BOOKMARK_IMPORT_STORAGE_KEY 变更后退出首存引导且不重挂载', async () => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible'
    })
    fetchUserSettingsMock.mockResolvedValue({
      ok: true,
      settings: { ...DEFAULT_USER_SETTINGS, chromeBookmarkSyncEnabled: false }
    })
    // 初始空库 + 旧 completed(0)；storage 变更后读到新 importedCount
    listMemoryItemsMock.mockResolvedValue({ ok: true, items: [], total: 0 })
    fetchChromeBookmarkImportStatusMock.mockResolvedValue({
      ok: true,
      state: completedImport({ importedCount: 0, totalCount: 0 })
    })

    harness = mountColdStart()
    const mountedApi = harness.api
    harness.api.importState.value = completedImport({ importedCount: 0, totalCount: 0 })
    harness.api.vaultState.value = 'empty'
    harness.api.bookmarkCount.value = 0
    expect(harness.api.firstSaveGuidanceMode.value).toBe(true)

    fetchChromeBookmarkImportStatusMock.mockClear()
    fetchUserSettingsMock.mockClear()
    listMemoryItemsMock.mockClear()
    fetchChromeBookmarkImportStatusMock.mockResolvedValue({
      ok: true,
      state: completedImport({ importedCount: 42 })
    })
    listMemoryItemsMock.mockResolvedValue({ ok: true, items: [{}], total: 42 })

    harness.api.handleVaultMembershipStorageChanged(
      {
        [CHROME_BOOKMARK_IMPORT_STORAGE_KEY]: {
          newValue: completedImport({ importedCount: 42 })
        }
      },
      'local'
    )
    await flushMicrotasks(12)

    expect(harness.api).toBe(mountedApi)
    expect(harness.api.importState.value?.importedCount).toBe(42)
    expect(harness.api.firstSaveGuidanceMode.value).toBe(false)
    expect(fetchChromeBookmarkImportStatusMock.mock.calls.length).toBeGreaterThanOrEqual(1)
  })

  it('首存 true→false 且有库存：鼓励只触发一次并 mark', async () => {
    fetchUserSettingsMock.mockResolvedValue({
      ok: true,
      settings: { ...DEFAULT_USER_SETTINGS, chromeBookmarkSyncEnabled: false }
    })
    listMemoryItemsMock.mockResolvedValue({ ok: true, items: [], total: 0 })
    fetchChromeBookmarkImportStatusMock.mockResolvedValue({
      ok: true,
      state: completedImport({ importedCount: 0, totalCount: 0 })
    })

    harness = mountColdStart()
    harness.api.importState.value = completedImport({ importedCount: 0, totalCount: 0 })
    harness.api.vaultState.value = 'empty'
    harness.api.bookmarkCount.value = 0
    expect(harness.api.firstSaveGuidanceMode.value).toBe(true)
    expect(harness.api.showFirstDataEncouragement.value).toBe(false)

    // 模拟导入完成：库存有种子 → 首存退场
    harness.api.importState.value = completedImport({ importedCount: 12 })
    harness.api.vaultState.value = 'ready'
    harness.api.bookmarkCount.value = 12
    await flushMicrotasks(12)

    expect(harness.api.firstSaveGuidanceMode.value).toBe(false)
    expect(harness.api.showFirstDataEncouragement.value).toBe(true)
    expect(markFirstDataEncouragementShownMock).toHaveBeenCalledTimes(1)
    expect(harness.api.idleEmptyCopy.value?.title).toBe('popup_first_data_title')
    expect(harness.api.idleEmptyCopy.value?.body).toBe('popup_first_data_body')
    expect(harness.api.idleEmptyCopy.value?.body).not.toMatch(/familiar|已熟悉|Close it|关掉它/i)

    // 同会话再切一次不会二次 mark（已展示中）
    harness.api.dismissFirstDataEncouragement()
    expect(harness.api.showFirstDataEncouragement.value).toBe(false)
  })

  it('首存 true→false 但鼓励已展示过：不再触发', async () => {
    readFirstDataEncouragementShownMock.mockResolvedValue(true)
    fetchUserSettingsMock.mockResolvedValue({
      ok: true,
      settings: { ...DEFAULT_USER_SETTINGS, chromeBookmarkSyncEnabled: false }
    })
    listMemoryItemsMock.mockResolvedValue({ ok: true, items: [], total: 0 })
    fetchChromeBookmarkImportStatusMock.mockResolvedValue({
      ok: true,
      state: completedImport({ importedCount: 0, totalCount: 0 })
    })

    harness = mountColdStart()
    harness.api.importState.value = completedImport({ importedCount: 0, totalCount: 0 })
    harness.api.vaultState.value = 'empty'
    harness.api.bookmarkCount.value = 0
    expect(harness.api.firstSaveGuidanceMode.value).toBe(true)

    harness.api.importState.value = completedImport({ importedCount: 8 })
    harness.api.vaultState.value = 'ready'
    harness.api.bookmarkCount.value = 8
    await flushMicrotasks(12)

    expect(harness.api.firstSaveGuidanceMode.value).toBe(false)
    expect(harness.api.showFirstDataEncouragement.value).toBe(false)
    expect(markFirstDataEncouragementShownMock).not.toHaveBeenCalled()
  })

  it('已开 Panel：USER_SETTINGS_STORAGE_KEY 变更会刷新 ingest 并启动导入状态读取', async () => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'visible'
    })
    fetchUserSettingsMock.mockResolvedValue({
      ok: true,
      settings: { ...DEFAULT_USER_SETTINGS, chromeBookmarkSyncEnabled: false }
    })
    fetchChromeBookmarkImportStatusMock.mockResolvedValue({
      ok: true,
      state: completedImport({ importedCount: 0, totalCount: 0 })
    })
    listMemoryItemsMock.mockResolvedValue({ ok: true, items: [], total: 0 })

    harness = mountColdStart()
    await flushMicrotasks()
    fetchUserSettingsMock.mockClear()
    fetchChromeBookmarkImportStatusMock.mockClear()

    fetchUserSettingsMock.mockResolvedValue({
      ok: true,
      settings: { ...DEFAULT_USER_SETTINGS, chromeBookmarkSyncEnabled: false }
    })
    fetchChromeBookmarkImportStatusMock.mockResolvedValue({
      ok: true,
      state: completedImport({ importedCount: 0, totalCount: 0 })
    })

    harness.api.handleVaultMembershipStorageChanged(
      {
        [USER_SETTINGS_STORAGE_KEY]: {
          newValue: { ...DEFAULT_USER_SETTINGS, chromeBookmarkSyncEnabled: false }
        }
      },
      'local'
    )
    await flushMicrotasks(12)

    expect(fetchUserSettingsMock.mock.calls.length).toBeGreaterThanOrEqual(1)
    expect(fetchChromeBookmarkImportStatusMock.mock.calls.length).toBeGreaterThanOrEqual(1)
  })
})

describe('useSidepanelColdStart · 冷启动状态轮询单飞 / 退避', () => {
  let harness: Harness | null = null

  beforeEach(() => {
    vi.useFakeTimers()
    listMemoryItemsMock.mockReset()
    fetchUserSettingsMock.mockReset()
    fetchBookmarkSyncStalenessMock.mockReset()
    fetchChromeBookmarkImportStatusMock.mockReset()
    fetchColdStartStatusMock.mockReset()

    listMemoryItemsMock.mockResolvedValue({ ok: true, items: [], total: 1 })
    fetchBookmarkSyncStalenessMock.mockResolvedValue({ ok: true, unsyncedCount: 0 })
    fetchUserSettingsMock.mockResolvedValue({
      ok: true,
      settings: { ...DEFAULT_USER_SETTINGS, chromeBookmarkSyncEnabled: false }
    })
    fetchChromeBookmarkImportStatusMock.mockResolvedValue({ ok: true, state: null })
  })

  afterEach(() => {
    harness?.api.stopImportPolling()
    harness?.api.stopColdStartPolling()
    harness?.scope.stop()
    harness = null
    vi.useRealTimers()
  })

  it('冷启动：请求未 resolve 时推进 5000ms 仍只调用 1 次；resolve 后再按 400ms 调度', async () => {
    const first = deferred<{
      ok: true
      state: ColdStartPipelineState
      enrichmentBatch: null
    }>()
    fetchColdStartStatusMock.mockReturnValueOnce(first.promise).mockResolvedValue({
      ok: true,
      state: runningColdStart({ rulesScanned: 2 }),
      enrichmentBatch: null
    })

    harness = mountColdStart()
    harness.api.startColdStartPolling()
    await flushMicrotasks()
    expect(fetchColdStartStatusMock).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(5000)
    await flushMicrotasks()
    expect(fetchColdStartStatusMock).toHaveBeenCalledTimes(1)

    first.resolve({
      ok: true,
      state: runningColdStart(),
      enrichmentBatch: null
    })
    await flushMicrotasks()
    expect(harness.api.coldStartState.value?.stage).toBe('rules')

    await vi.advanceTimersByTimeAsync(COLD_START_POLL_INTERVAL_MS - 1)
    await flushMicrotasks()
    expect(fetchColdStartStatusMock).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1)
    await flushMicrotasks()
    expect(fetchColdStartStatusMock).toHaveBeenCalledTimes(2)
  })

  it('冷启动：连续失败第二轮 800ms、第三轮再隔 1600ms，第三次后 readFailed', async () => {
    fetchColdStartStatusMock.mockResolvedValue({
      ok: false,
      errorCode: 'COLD_START_STATUS_READ_FAILED'
    })

    harness = mountColdStart()
    harness.api.startColdStartPolling()
    await flushMicrotasks()
    expect(fetchColdStartStatusMock).toHaveBeenCalledTimes(1)
    expect(harness.api.coldStartStatusReadFailed.value).toBe(false)

    await vi.advanceTimersByTimeAsync(getStatusPollDelayMs(COLD_START_POLL_INTERVAL_MS, 1) - 1)
    await flushMicrotasks()
    expect(fetchColdStartStatusMock).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1)
    await flushMicrotasks()
    expect(fetchColdStartStatusMock).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(getStatusPollDelayMs(COLD_START_POLL_INTERVAL_MS, 2) - 1)
    await flushMicrotasks()
    expect(fetchColdStartStatusMock).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(1)
    await flushMicrotasks()
    expect(fetchColdStartStatusMock).toHaveBeenCalledTimes(3)
    expect(harness.api.coldStartStatusReadFailed.value).toBe(true)
  })

  it('冷启动：stop 后旧请求 resolve 不得 probe 或继续调用', async () => {
    const pending = deferred<{
      ok: true
      state: ColdStartPipelineState
      enrichmentBatch: null
    }>()
    fetchColdStartStatusMock.mockReturnValueOnce(pending.promise)

    harness = mountColdStart()
    harness.api.startColdStartPolling()
    await flushMicrotasks()
    expect(fetchColdStartStatusMock).toHaveBeenCalledTimes(1)

    listMemoryItemsMock.mockClear()
    harness.api.stopColdStartPolling()

    pending.resolve({
      ok: true,
      state: {
        version: 1,
        status: 'ready',
        stage: 'done',
        importImportedCount: 0,
        rulesScanned: 0,
        rulesUpdated: 0,
        aiEmbedAttempted: 0,
        aiEmbedWritten: 0,
        aiLlmEnqueued: 0,
        readyAt: '2026-11-29T00:00:00.000Z'
      },
      enrichmentBatch: null
    })
    await flushMicrotasks()
    await vi.advanceTimersByTimeAsync(5000)
    await flushMicrotasks()

    expect(harness.api.coldStartState.value).toBeNull()
    expect(listMemoryItemsMock).not.toHaveBeenCalled()
    expect(fetchColdStartStatusMock).toHaveBeenCalledTimes(1)
  })
})
