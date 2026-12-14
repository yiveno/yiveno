/**
 * 修复条定高契约：相位切换共用同一槽节点与 class；零计数不挂载；SFC 含 min-height。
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
    await nextTick()
    await Promise.resolve()
    await nextTick()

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
    await nextTick()
    await Promise.resolve()
    await nextTick()
    expect(root.querySelector('[data-testid="vault-excerpt-media-repair-slot"]')).toBeNull()
  })
})
