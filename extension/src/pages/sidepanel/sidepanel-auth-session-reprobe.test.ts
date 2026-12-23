/**
 * 会话变更调度：须同时触发身份 / 金库 / 空库分流重探（禁漏接）。
 */
import { describe, expect, it, vi } from 'vitest'

import { scheduleSidePanelAuthSessionReprobe } from '@/pages/sidepanel/sidepanel-auth-session-reprobe'

describe('scheduleSidePanelAuthSessionReprobe', () => {
  it('session 变更调度：清芯片缓存 + 身份 + 称呼 + 金库重探 + 空库分流', async () => {
    const clearClueUrlChipTitleCache = vi.fn()
    const loadGreetingIdentity = vi.fn(async () => undefined)
    const loadPreferredName = vi.fn()
    const probeMemoryVault = vi.fn(async () => undefined)
    const refreshEmptyVaultCloudSync = vi.fn(async () => undefined)

    scheduleSidePanelAuthSessionReprobe({
      clearClueUrlChipTitleCache,
      loadGreetingIdentity,
      loadPreferredName,
      probeMemoryVault,
      refreshEmptyVaultCloudSync
    })

    expect(clearClueUrlChipTitleCache).toHaveBeenCalledOnce()
    expect(probeMemoryVault).toHaveBeenCalledOnce()
    expect(refreshEmptyVaultCloudSync).toHaveBeenCalledOnce()
    expect(loadGreetingIdentity).toHaveBeenCalledOnce()

    await vi.waitFor(() => expect(loadPreferredName).toHaveBeenCalledOnce())
  })
})
