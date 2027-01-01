/**
 * 返回重点本并关闭当前详情标签页（读完关闭 / 删除后返回共用）：
 * 先激活已有 vault 标签页（不重载不改址以保持列表滚动位置），
 * 成功后温和关闭当前 detail 标签页；激活失败时抛出且不关当前标签页。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const focusOrOpenVaultTab = vi.fn()

vi.mock('@/infrastructure/browser/extension-tab', () => ({
  focusOrOpenVaultTab: (...args: unknown[]) => focusOrOpenVaultTab(...args),
  focusOrOpenReviewTab: vi.fn(),
  focusOrOpenSettingsTab: vi.fn()
}))

import {
  returnToExtensionVaultAfterDelete,
  returnToExtensionVaultAndCloseCurrent
} from '@/infrastructure/browser/extension-pages'

describe('returnToExtensionVaultAndCloseCurrent', () => {
  const originalChrome = globalThis.chrome

  beforeEach(() => {
    focusOrOpenVaultTab.mockReset()
  })

  afterEach(() => {
    globalThis.chrome = originalChrome
    vi.clearAllMocks()
  })

  it('先聚焦重点本（无 query 保持原列表与滚动位置），再关闭当前详情标签页', async () => {
    focusOrOpenVaultTab.mockResolvedValue(true)
    const getCurrent = vi.fn().mockResolvedValue({ id: 42 })
    const remove = vi.fn().mockResolvedValue(undefined)
    globalThis.chrome = {
      tabs: { getCurrent, remove }
    } as unknown as typeof chrome

    await returnToExtensionVaultAndCloseCurrent()

    expect(focusOrOpenVaultTab).toHaveBeenCalledTimes(1)
    expect(focusOrOpenVaultTab).toHaveBeenCalledWith(undefined)
    expect(getCurrent).toHaveBeenCalledTimes(1)
    expect(remove).toHaveBeenCalledWith(42)
  })

  it('聚焦重点本失败时抛错且不关闭当前详情标签页', async () => {
    focusOrOpenVaultTab.mockResolvedValue(false)
    const getCurrent = vi.fn().mockResolvedValue({ id: 42 })
    const remove = vi.fn().mockResolvedValue(undefined)
    globalThis.chrome = {
      tabs: { getCurrent, remove }
    } as unknown as typeof chrome

    await expect(returnToExtensionVaultAndCloseCurrent()).rejects.toThrow('OPEN_VAULT_FAILED')
    expect(remove).not.toHaveBeenCalled()
  })

  it('删除后返回别名复用同一关页路径', async () => {
    focusOrOpenVaultTab.mockResolvedValue(true)
    const getCurrent = vi.fn().mockResolvedValue({ id: 7 })
    const remove = vi.fn().mockResolvedValue(undefined)
    globalThis.chrome = {
      tabs: { getCurrent, remove }
    } as unknown as typeof chrome

    await returnToExtensionVaultAfterDelete()
    expect(remove).toHaveBeenCalledWith(7)
  })
})
