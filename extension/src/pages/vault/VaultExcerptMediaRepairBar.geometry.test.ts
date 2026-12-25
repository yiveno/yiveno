/**
 * 修复条定高契约：相位切换共用同一槽节点与 class；零计数不挂载；SFC 含 min-height。
 * 另：storage.onChanged 驱动盘点刷新（无 setInterval）；归零隐藏；卸载卸监听。
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { createApp, nextTick, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import VaultExcerptMediaRepairBar from '@/pages/vault/VaultExcerptMediaRepairBar.vue'
import {
  getExcerptMediaRepairInventory,
  getExcerptMediaRepairProgress,
  startExcerptMediaRepair
} from '@/infrastructure/messaging/background-client'
import { EXCERPT_MEDIA_REPAIR_INVENTORY_CACHE_KEY } from '@/infrastructure/storage/excerpt-media-repair-inventory-cache-key'
import { MEMORY_VAULT_REVISION_LOCAL_KEY } from '@/infrastructure/storage/memory-vault-revision-key'

vi.mock('@/infrastructure/messaging/background-client', () => ({
  getExcerptMediaRepairInventory: vi.fn(),
  getExcerptMediaRepairProgress: vi.fn(),
  startExcerptMediaRepair: vi.fn(),
  cancelExcerptMediaRepair: vi.fn(async () => ({
    ok: true as const,
    cancelled: true,
    deletedPending: 1
  }))
}))

vi.mock('@/infrastructure/i18n/t', () => ({
  t: (key: string, args?: string[]) => (args ? `${key}:${args.join(',')}` : key)
}))

const inventoryDefaults = {
  sourceFetchQueueRemaining: 0,
  dueSourceFetchCount: 0,
  sourceMediaFetchInFlight: false
} as const

const inventoryMock = vi.mocked(getExcerptMediaRepairInventory)
const progressMock = vi.mocked(getExcerptMediaRepairProgress)
const startMock = vi.mocked(startExcerptMediaRepair)

type StorageChangedHandler = (
  changes: { [key: string]: chrome.storage.StorageChange },
  areaName: string
) => void

async function flushMount(): Promise<void> {
  await nextTick()
  await Promise.resolve()
  await nextTick()
  await Promise.resolve()
  await nextTick()
}

describe('VaultExcerptMediaRepairBar 几何', () => {
  let app: App | null = null
  let root: HTMLElement
  let onChangedAdd: ReturnType<typeof vi.fn>
  let onChangedRemove: ReturnType<typeof vi.fn>
  let storageHandler: StorageChangedHandler | null

  beforeEach(() => {
    root = document.createElement('div')
    document.body.appendChild(root)
    storageHandler = null
    onChangedAdd = vi.fn((handler: StorageChangedHandler) => {
      storageHandler = handler
    })
    onChangedRemove = vi.fn((handler: StorageChangedHandler) => {
      if (storageHandler === handler) {
        storageHandler = null
      }
    })
    vi.stubGlobal('chrome', {
      storage: {
        onChanged: {
          addListener: onChangedAdd,
          removeListener: onChangedRemove
        }
      }
    })
    inventoryMock.mockResolvedValue({
      ok: true,
      excerptCount: 2,
      imageCount: 3,
      fromCache: false,
      vaultRevision: 1,
      cloudMediaPullInFlight: false,
      ...inventoryDefaults
    })
    progressMock.mockResolvedValue({
      ok: true,
      jobId: null,
      status: 'idle',
      total: 0,
      completed: 0,
      failed: 0,
      remaining: 0,
      failureBuckets: [],
      goneCount: 0,
      authRequiredCount: 0
    })
    startMock.mockResolvedValue({
      ok: true,
      started: true,
      jobId: 'job-1',
      enqueuedCount: 3,
      excerptCount: 2,
      imageCount: 3
    })
  })

  afterEach(() => {
    app?.unmount()
    app = null
    root.remove()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('SFC 定高槽含 min-height calc', () => {
    const vue = readFileSync(resolve(__dirname, 'VaultExcerptMediaRepairBar.vue'), 'utf8')
    expect(vue).toMatch(/\.vault-excerpt-media-repair-slot\s*\{[\s\S]*?min-height:\s*calc\(/)
  })

  it('idle→running 同槽节点；零计数不挂载槽', async () => {
    app = createApp(VaultExcerptMediaRepairBar)
    app.mount(root)
    await flushMount()

    const slot = root.querySelector(
      '[data-testid="vault-excerpt-media-repair-slot"]'
    ) as HTMLElement | null
    expect(slot).toBeTruthy()
    expect(slot!.classList.contains('vault-excerpt-media-repair-slot')).toBe(true)
    expect(slot!.getAttribute('data-phase')).toBe('manual')

    const startBtn = root.querySelector(
      '[data-testid="vault-excerpt-media-repair-start"]'
    ) as HTMLButtonElement
    startBtn.click()
    await nextTick()
    await nextTick()

    const slotRunning = root.querySelector(
      '[data-testid="vault-excerpt-media-repair-slot"]'
    ) as HTMLElement
    // 同槽：相位变 running，class 仍为定高槽
    expect(slotRunning).toBe(slot)
    expect(slotRunning.getAttribute('data-phase')).toBe('running')
    expect(slotRunning.classList.contains('vault-excerpt-media-repair-slot')).toBe(true)
    expect(root.querySelector('[data-testid="vault-excerpt-media-repair-running"]')).toBeTruthy()

    app.unmount()
    app = null
    root.replaceChildren()

    inventoryMock.mockResolvedValue({
      ok: true,
      excerptCount: 0,
      imageCount: 0,
      fromCache: true,
      vaultRevision: 1,
      cloudMediaPullInFlight: false,
      ...inventoryDefaults
    })
    app = createApp(VaultExcerptMediaRepairBar)
    app.mount(root)
    await flushMount()
    expect(root.querySelector('[data-testid="vault-excerpt-media-repair-slot"]')).toBeNull()
  })

  it('拉回在途：显示 cloud_pulling，无存本机按钮', async () => {
    inventoryMock.mockResolvedValue({
      ok: true,
      excerptCount: 4,
      imageCount: 16,
      fromCache: false,
      vaultRevision: 1,
      cloudMediaPullInFlight: true,
      ...inventoryDefaults
    })
    app = createApp(VaultExcerptMediaRepairBar)
    app.mount(root)
    await flushMount()

    expect(
      root.querySelector('[data-testid="vault-excerpt-media-repair-cloud-pulling"]')
    ).toBeTruthy()
    expect(root.querySelector('[data-testid="vault-excerpt-media-repair-start"]')).toBeNull()
    expect(root.querySelector('[data-testid="vault-excerpt-media-repair-idle"]')).toBeNull()
    expect(
      root
        .querySelector('[data-testid="vault-excerpt-media-repair-slot"]')
        ?.getAttribute('data-phase')
    ).toBe('cloud_pulling')
  })

  it('源站自动抓取在途：显示 source_fetching，无存本机按钮', async () => {
    inventoryMock.mockResolvedValue({
      ok: true,
      excerptCount: 0,
      imageCount: 0,
      fromCache: false,
      vaultRevision: 1,
      cloudMediaPullInFlight: false,
      sourceFetchQueueRemaining: 5,
      dueSourceFetchCount: 5,
      sourceMediaFetchInFlight: true
    })
    app = createApp(VaultExcerptMediaRepairBar)
    app.mount(root)
    await flushMount()

    expect(
      root.querySelector('[data-testid="vault-excerpt-media-repair-source-fetching"]')
    ).toBeTruthy()
    expect(root.querySelector('[data-testid="vault-excerpt-media-repair-start"]')).toBeNull()
    expect(
      root
        .querySelector('[data-testid="vault-excerpt-media-repair-slot"]')
        ?.getAttribute('data-phase')
    ).toBe('source_fetching')
  })

  it('拉回排空后真缺口：显示手动存本机；无缺口不显示', async () => {
    inventoryMock.mockResolvedValue({
      ok: true,
      excerptCount: 2,
      imageCount: 3,
      fromCache: false,
      vaultRevision: 1,
      cloudMediaPullInFlight: false,
      ...inventoryDefaults
    })
    app = createApp(VaultExcerptMediaRepairBar)
    app.mount(root)
    await flushMount()
    expect(root.querySelector('[data-testid="vault-excerpt-media-repair-idle"]')).toBeTruthy()
    expect(root.querySelector('[data-testid="vault-excerpt-media-repair-start"]')).toBeTruthy()

    inventoryMock.mockResolvedValue({
      ok: true,
      excerptCount: 0,
      imageCount: 0,
      fromCache: false,
      vaultRevision: 2,
      cloudMediaPullInFlight: false,
      ...inventoryDefaults
    })
    storageHandler?.({ [MEMORY_VAULT_REVISION_LOCAL_KEY]: { newValue: 2 } }, 'local')
    await flushMount()
    expect(root.querySelector('[data-testid="vault-excerpt-media-repair-slot"]')).toBeNull()
  })

  it('storage.onChanged 刷新盘点；归零隐藏；卸载卸监听', async () => {
    app = createApp(VaultExcerptMediaRepairBar)
    app.mount(root)
    await flushMount()

    expect(root.querySelector('[data-testid="vault-excerpt-media-repair-idle"]')).toBeTruthy()
    expect(onChangedAdd).toHaveBeenCalledTimes(1)
    expect(storageHandler).toBeTruthy()
    const afterMountCalls = inventoryMock.mock.calls.length
    expect(afterMountCalls).toBeGreaterThanOrEqual(1)

    // session 库存缓存变更 → 无 forceRefresh 再拉
    storageHandler?.(
      { [EXCERPT_MEDIA_REPAIR_INVENTORY_CACHE_KEY]: { newValue: { excerptCount: 2 } } },
      'session'
    )
    await flushMount()
    expect(inventoryMock.mock.calls.length).toBe(afterMountCalls + 1)
    const cachePayload = inventoryMock.mock.calls.at(-1)?.[0]
    expect(cachePayload === undefined || cachePayload.forceRefresh !== true).toBe(true)

    // local vault revision → forceRefresh
    storageHandler?.({ [MEMORY_VAULT_REVISION_LOCAL_KEY]: { newValue: 2 } }, 'local')
    await flushMount()
    expect(inventoryMock.mock.calls.length).toBe(afterMountCalls + 2)
    expect(inventoryMock.mock.calls.at(-1)?.[0]).toEqual({ forceRefresh: true })

    inventoryMock.mockResolvedValue({
      ok: true,
      excerptCount: 0,
      imageCount: 0,
      fromCache: false,
      vaultRevision: 2,
      cloudMediaPullInFlight: false,
      ...inventoryDefaults
    })
    storageHandler?.(
      { [EXCERPT_MEDIA_REPAIR_INVENTORY_CACHE_KEY]: { newValue: { excerptCount: 0 } } },
      'session'
    )
    await flushMount()
    expect(root.querySelector('[data-testid="vault-excerpt-media-repair-slot"]')).toBeNull()

    const callsAfterZero = inventoryMock.mock.calls.length
    storageHandler?.(
      { [EXCERPT_MEDIA_REPAIR_INVENTORY_CACHE_KEY]: { newValue: { excerptCount: 0 } } },
      'session'
    )
    await flushMount()
    // 槽已隐藏仍可收到事件；再拉一次可接受，但不该因计时器空转
    expect(inventoryMock.mock.calls.length).toBeGreaterThanOrEqual(callsAfterZero)

    app.unmount()
    app = null
    expect(onChangedRemove).toHaveBeenCalledTimes(1)
    expect(storageHandler).toBeNull()
  })

  it('盘点失败保留上次计数，不装零闪烁', async () => {
    app = createApp(VaultExcerptMediaRepairBar)
    app.mount(root)
    await flushMount()
    expect(root.querySelector('[data-testid="vault-excerpt-media-repair-idle"]')).toBeTruthy()
    expect(
      root.querySelector('[data-testid="vault-excerpt-media-repair-idle"]')?.textContent
    ).toContain('2,3')

    inventoryMock.mockResolvedValueOnce({
      ok: false,
      error: 'network',
      errorCode: 'UNKNOWN'
    } as never)
    storageHandler?.({ [EXCERPT_MEDIA_REPAIR_INVENTORY_CACHE_KEY]: { newValue: {} } }, 'session')
    await flushMount()
    expect(root.querySelector('[data-testid="vault-excerpt-media-repair-idle"]')).toBeTruthy()
    expect(
      root.querySelector('[data-testid="vault-excerpt-media-repair-idle"]')?.textContent
    ).toContain('2,3')
  })
})
