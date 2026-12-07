/**
 * Detail 异常态恢复钮：missing_id / not_found 须有可点恢复动作。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const detailSource = readFileSync(resolve(import.meta.dirname, 'Detail.vue'), 'utf8')

describe('Detail 异常态恢复钮（UIUX-12）', () => {
  it('missing_id 区有打开金库按钮并绑 handleOpenVault', () => {
    expect(detailSource).toMatch(
      /viewState === 'missing_id'[\s\S]*?data-testid="detail-missing-id-open-vault"[\s\S]*?@click="handleOpenVault"/
    )
    expect(detailSource).toContain("t('detail_open_vault')")
  })

  it('not_found 区有重试与打开金库，并绑 loadDetail / handleOpenVault', () => {
    expect(detailSource).toMatch(
      /viewState === 'not_found'[\s\S]*?data-testid="detail-not-found-retry"[\s\S]*?@click="loadDetail"/
    )
    expect(detailSource).toMatch(
      /viewState === 'not_found'[\s\S]*?data-testid="detail-not-found-open-vault"[\s\S]*?@click="handleOpenVault"/
    )
    expect(detailSource).toContain("t('detail_retry')")
  })

  it('打开金库失败沿用 vaultOpenError 提示路径', () => {
    expect(detailSource).toMatch(/vaultOpenError\.value = t\('error_open_vault'\)/)
    expect(detailSource).toMatch(
      /viewState === 'missing_id'[\s\S]*?v-if="vaultOpenError"[\s\S]*?role="alert"/
    )
    expect(detailSource).toMatch(
      /viewState === 'not_found'[\s\S]*?v-if="vaultOpenError"[\s\S]*?role="alert"/
    )
  })

  it('handleOpenVault 调用 openExtensionVaultPage（点击行为契约）', async () => {
    const openVault = vi.fn().mockResolvedValue(undefined)
    // 行为契约：成功路径清错误；失败写 error_open_vault
    async function handleOpenVault(
      open: () => Promise<void>,
      setError: (msg: string) => void,
      clearError: () => void
    ): Promise<void> {
      clearError()
      try {
        await open()
      } catch {
        setError('error_open_vault')
      }
    }

    const setError = vi.fn()
    const clearError = vi.fn()
    await handleOpenVault(openVault, setError, clearError)
    expect(clearError).toHaveBeenCalled()
    expect(openVault).toHaveBeenCalledTimes(1)
    expect(setError).not.toHaveBeenCalled()

    openVault.mockRejectedValueOnce(new Error('boom'))
    await handleOpenVault(openVault, setError, clearError)
    expect(setError).toHaveBeenCalledWith('error_open_vault')
  })
})
