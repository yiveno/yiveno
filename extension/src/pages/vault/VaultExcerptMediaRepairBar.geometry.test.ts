/**
 * 修复条定高契约：相位切换共用同一槽节点与 class；零计数不挂载；SFC 含 min-height。
 * 另：idle 盘点轮询（计数>0）、归零停轮询隐藏、卸载停轮询。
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

const inventoryMock = vi.mocked(getExcerptMediaRepairInventory)
const progressMock = vi.mocked(getExcerptMediaRepairProgress)
const startMock = vi.mocked(startExcerptMediaRepair)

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

  beforeEach(() => {
    root = document.createElement('div')
    document.body.appendChild(root)
    vi.stubGlobal('chrome', {
      storage: {
        onChanged: {
          addListener: vi.fn(),
          removeListener: vi.fn()
        }
      }
    })
    inventoryMock.mockResolvedValue({
      ok: true,
      excerptCount: 2,
      imageCount: 3,
      fromCache: false,
      vaultRevision: 1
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
    expect(slot!.getAttribute('data-phase')).toBe('idle')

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
      vaultRevision: 1
    })
    app = createApp(VaultExcerptMediaRepairBar)
    app.mount(root)
    await flushMount()
    expect(root.querySelector('[data-testid="vault-excerpt-media-repair-slot"]')).toBeNull()
  })

  it('计数大于零时每 3s 盘点；归零停轮询并隐藏；卸载停轮询', async () => {
    vi.useFakeTimers()
    app = createApp(VaultExcerptMediaRepairBar)
    app.mount(root)
    await flushMount()

    expect(root.querySelector('[data-testid="vault-excerpt-media-repair-idle"]')).toBeTruthy()
    const afterMountCalls = inventoryMock.mock.calls.length
    expect(afterMountCalls).toBeGreaterThanOrEqual(1)

    // 3s 内不该再拉；到期后无 forceRefresh 再拉一次
    await vi.advanceTimersByTimeAsync(2_999)
    expect(inventoryMock.mock.calls.length).toBe(afterMountCalls)

    await vi.advanceTimersByTimeAsync(1)
    await flushMount()
    expect(inventoryMock.mock.calls.length).toBe(afterMountCalls + 1)
    const pollPayload = inventoryMock.mock.calls.at(-1)?.[0]
    expect(pollPayload === undefined || pollPayload.forceRefresh !== true).toBe(true)

    inventoryMock.mockResolvedValue({
      ok: true,
      excerptCount: 0,
      imageCount: 0,
      fromCache: false,
      vaultRevision: 1
    })
    await vi.advanceTimersByTimeAsync(3_000)
    await flushMount()
    expect(root.querySelector('[data-testid="vault-excerpt-media-repair-slot"]')).toBeNull()

    const callsAfterZero = inventoryMock.mock.calls.length
    await vi.advanceTimersByTimeAsync(6_000)
    expect(inventoryMock.mock.calls.length).toBe(callsAfterZero)

    // 重新挂载有计数 → 卸载后停轮询
    inventoryMock.mockResolvedValue({
      ok: true,
      excerptCount: 1,
      imageCount: 1,
      fromCache: false,
      vaultRevision: 1
    })
    app.unmount()
    app = null
    root.replaceChildren()
    app = createApp(VaultExcerptMediaRepairBar)
    app.mount(root)
    await flushMount()
    const beforeUnmount = inventoryMock.mock.calls.length
    await vi.advanceTimersByTimeAsync(3_000)
    await flushMount()
    expect(inventoryMock.mock.calls.length).toBeGreaterThan(beforeUnmount)

    const afterPoll = inventoryMock.mock.calls.length
    app.unmount()
    app = null
    await vi.advanceTimersByTimeAsync(9_000)
    expect(inventoryMock.mock.calls.length).toBe(afterPoll)
  })

  it('盘点轮询失败保留上次计数，不装零闪烁', async () => {
    vi.useFakeTimers()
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
    await vi.advanceTimersByTimeAsync(3_000)
    await flushMount()
    expect(root.querySelector('[data-testid="vault-excerpt-media-repair-idle"]')).toBeTruthy()
    expect(
      root.querySelector('[data-testid="vault-excerpt-media-repair-idle"]')?.textContent
    ).toContain('2,3')
  })
})
