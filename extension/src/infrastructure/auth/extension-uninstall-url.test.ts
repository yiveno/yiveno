import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.stubEnv('VITE_WEBSITE_URL', 'https://yiveno.com')
vi.stubEnv('VITE_API_BASE_URL', 'https://api.yiveno.com')

import {
  buildExtensionUninstallPageUrl,
  clearExtensionUninstallRevoke,
  ensureExtensionUninstallFeedbackUrl,
  registerExtensionUninstallRevoke,
  UNINSTALL_REVOKE_TOKEN_STORAGE_KEY
} from '@/infrastructure/auth/extension-uninstall-url'

describe('extension-uninstall-url', () => {
  beforeEach(() => {
    vi.stubGlobal('chrome', {
      storage: {
        local: {
          get: vi.fn(async () => ({})),
          set: vi.fn(async () => undefined),
          remove: vi.fn(async () => undefined)
        }
      },
      runtime: {
        // Chrome 99+：原生 Promise，无回调
        setUninstallURL: vi.fn(async (_url: string) => undefined),
        lastError: undefined
      }
    })
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ success: true }), { status: 200 }))
    )
  })

  it('buildExtensionUninstallPageUrl 无 token 仅反馈路径', () => {
    const url = buildExtensionUninstallPageUrl()
    expect(url).toBe('https://yiveno.com/auth/extension-uninstalled')
    expect(url).not.toContain('token=')
  })

  it('buildExtensionUninstallPageUrl 含 token', () => {
    const token = 't'.repeat(64)
    const url = buildExtensionUninstallPageUrl(token)
    expect(url).toContain('https://yiveno.com/auth/extension-uninstalled')
    expect(url).toContain(`token=${token}`)
  })

  it('ensure 无 storage token 时登记无 token 反馈 URL', async () => {
    await ensureExtensionUninstallFeedbackUrl()
    expect(chrome.runtime.setUninstallURL).toHaveBeenCalledWith(
      'https://yiveno.com/auth/extension-uninstalled'
    )
  })

  it('ensure 有 storage token 时 URL 带 token', async () => {
    const token = 't'.repeat(64)
    vi.mocked(chrome.storage.local.get).mockImplementation(async () => ({
      [UNINSTALL_REVOKE_TOKEN_STORAGE_KEY]: { token }
    }))
    await ensureExtensionUninstallFeedbackUrl()
    expect(chrome.runtime.setUninstallURL).toHaveBeenCalledWith(expect.stringContaining(token))
  })

  it('register 写入 storage 并 setUninstallURL', async () => {
    const token = 't'.repeat(64)
    await registerExtensionUninstallRevoke(token)
    expect(chrome.storage.local.set).toHaveBeenCalledWith({
      [UNINSTALL_REVOKE_TOKEN_STORAGE_KEY]: { token }
    })
    expect(chrome.runtime.setUninstallURL).toHaveBeenCalledWith(expect.stringContaining(token))
  })

  it('register 空 token 清 storage 仍保留反馈 URL', async () => {
    await registerExtensionUninstallRevoke(null)
    expect(chrome.storage.local.remove).toHaveBeenCalled()
    expect(chrome.runtime.setUninstallURL).toHaveBeenCalledWith(
      'https://yiveno.com/auth/extension-uninstalled'
    )
    expect(chrome.runtime.setUninstallURL).not.toHaveBeenCalledWith('')
  })

  it('P1-14：clear 先清本地 URL 再 POST 销票', async () => {
    const token = 't'.repeat(64)
    vi.mocked(chrome.storage.local.get).mockImplementation(async () => ({
      [UNINSTALL_REVOKE_TOKEN_STORAGE_KEY]: { token }
    }))
    const order: string[] = []
    vi.mocked(chrome.runtime.setUninstallURL).mockImplementation(async () => {
      order.push('setUninstallURL')
    })
    vi.mocked(fetch).mockImplementation(async () => {
      order.push('fetch')
      return new Response(JSON.stringify({ success: true }), { status: 200 })
    })
    await clearExtensionUninstallRevoke({ revokeRemote: true })
    expect(order[0]).toBe('setUninstallURL')
    expect(order).toContain('fetch')
    expect(order.indexOf('setUninstallURL')).toBeLessThan(order.indexOf('fetch'))
    expect(chrome.runtime.setUninstallURL).toHaveBeenCalledWith(
      'https://yiveno.com/auth/extension-uninstalled'
    )
  })

  it('P1-14：register 替换票先写新再销旧', async () => {
    const oldToken = 'o'.repeat(64)
    const newToken = 'n'.repeat(64)
    vi.mocked(chrome.storage.local.get).mockImplementation(async () => ({
      [UNINSTALL_REVOKE_TOKEN_STORAGE_KEY]: { token: oldToken }
    }))
    const order: string[] = []
    vi.mocked(chrome.storage.local.set).mockImplementation(async () => {
      order.push('set')
    })
    vi.mocked(fetch).mockImplementation(async () => {
      order.push('fetch')
      return new Response(JSON.stringify({ success: true }), { status: 200 })
    })
    await registerExtensionUninstallRevoke(newToken)
    expect(order[0]).toBe('set')
    expect(order).toContain('fetch')
    expect(order.indexOf('set')).toBeLessThan(order.indexOf('fetch'))
    expect(chrome.storage.local.set).toHaveBeenCalledWith({
      [UNINSTALL_REVOKE_TOKEN_STORAGE_KEY]: { token: newToken }
    })
    expect(fetch).toHaveBeenCalledWith(
      'https://api.yiveno.com/api/auth/extension-uninstall-revoke',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ token: oldToken })
      })
    )
  })

  it('clear 无 token 时用 deviceTokenFallback 走 device-revoke-self', async () => {
    await clearExtensionUninstallRevoke({
      revokeRemote: true,
      deviceTokenFallback: 'ydt_' + 'a'.repeat(64)
    })
    expect(fetch).toHaveBeenCalledWith(
      'https://api.yiveno.com/api/auth/device-revoke-self',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({
          authorization: expect.stringMatching(/^Bearer ydt_/)
        })
      })
    )
    expect(chrome.runtime.setUninstallURL).toHaveBeenCalledWith(
      'https://yiveno.com/auth/extension-uninstalled'
    )
  })
})
