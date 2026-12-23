/**
 * syncRuntime 离开 running 且 vaultEmpty 时触发调用方重探。
 */
import { createApp, defineComponent, nextTick, ref, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { fetchSyncStatusMock, getSyncRuntimeMock, setSyncEnabledMock, watchSyncRuntimeStorageMock } =
  vi.hoisted(() => ({
    fetchSyncStatusMock: vi.fn(),
    getSyncRuntimeMock: vi.fn(),
    setSyncEnabledMock: vi.fn(),
    watchSyncRuntimeStorageMock: vi.fn()
  }))

vi.mock('@/infrastructure/messaging/background-client', () => ({
  fetchSyncStatus: (...args: unknown[]) => fetchSyncStatusMock(...args),
  setSyncEnabled: (...args: unknown[]) => setSyncEnabledMock(...args)
}))

vi.mock('@/infrastructure/identity/sync-runtime-service', () => ({
  getSyncRuntime: (...args: unknown[]) => getSyncRuntimeMock(...args),
  watchSyncRuntimeStorage: (...args: unknown[]) => watchSyncRuntimeStorageMock(...args)
}))

import { useEmptyVaultCloudSyncSurface } from '@/pages/shared/use-empty-vault-cloud-sync-surface'

describe('useEmptyVaultCloudSyncSurface · sync 收起重探', () => {
  let app: App | null = null
  let host: HTMLElement | null = null
  let runtimeWatchCb: (() => void) | null = null

  beforeEach(() => {
    vi.clearAllMocks()
    runtimeWatchCb = null
    watchSyncRuntimeStorageMock.mockImplementation((cb: () => void) => {
      runtimeWatchCb = cb
      return () => {
        runtimeWatchCb = null
      }
    })
    fetchSyncStatusMock.mockResolvedValue({
      ok: true,
      signedIn: true,
      syncEnabled: true
    })
    getSyncRuntimeMock.mockResolvedValue({ state: 'idle' as const })
  })

  afterEach(() => {
    app?.unmount()
    app = null
    host?.remove()
    host = null
  })

  function mountSurface(input: {
    vaultEmpty: boolean
    onSyncSettledWhileVaultEmpty?: () => void
  }): void {
    host = document.createElement('div')
    document.body.appendChild(host)
    const mountPoint = document.createElement('div')
    host.appendChild(mountPoint)
    const vaultEmpty = ref(input.vaultEmpty)
    app = createApp(
      defineComponent({
        setup() {
          useEmptyVaultCloudSyncSurface({
            vaultEmpty,
            ...(input.onSyncSettledWhileVaultEmpty
              ? { onSyncSettledWhileVaultEmpty: input.onSyncSettledWhileVaultEmpty }
              : {})
          })
          return () => null
        }
      })
    )
    app.mount(mountPoint)
  }

  it('running → idle 且 vaultEmpty → 调用 onSyncSettledWhileVaultEmpty', async () => {
    const onSettled = vi.fn()
    getSyncRuntimeMock.mockResolvedValueOnce({
      state: 'running' as const,
      startedAt: new Date().toISOString(),
      progressPhase: 'align_remote' as const
    })

    mountSurface({ vaultEmpty: true, onSyncSettledWhileVaultEmpty: onSettled })

    await vi.waitFor(() => expect(getSyncRuntimeMock).toHaveBeenCalled())
    expect(onSettled).not.toHaveBeenCalled()

    getSyncRuntimeMock.mockResolvedValue({
      state: 'idle' as const,
      lastCompletedAt: new Date().toISOString()
    })
    runtimeWatchCb?.()
    await vi.waitFor(() => expect(onSettled).toHaveBeenCalledOnce())
  })

  it('running → idle 但非空库 → 不重探', async () => {
    const onSettled = vi.fn()
    getSyncRuntimeMock.mockResolvedValueOnce({
      state: 'running' as const,
      startedAt: new Date().toISOString()
    })

    mountSurface({ vaultEmpty: false, onSyncSettledWhileVaultEmpty: onSettled })

    await vi.waitFor(() => expect(getSyncRuntimeMock).toHaveBeenCalled())
    getSyncRuntimeMock.mockResolvedValue({ state: 'idle' as const })
    runtimeWatchCb?.()
    await nextTick()
    await new Promise(resolve => {
      setTimeout(resolve, 20)
    })
    expect(onSettled).not.toHaveBeenCalled()
  })
})
