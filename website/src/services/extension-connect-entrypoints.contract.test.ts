/**
 * P0：官网 Connect 入口对账——UI 只经 runExtensionConnectFromWebsite；
 * registerDeviceFromWebsite 仅 extension-auth-handoff 内部调用。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const websiteRoot = resolve(import.meta.dirname, '..')

function readWebsite(rel: string): string {
  return readFileSync(resolve(websiteRoot, rel), 'utf8')
}

describe('extension connect entrypoints contract', () => {
  it('AuthCallback / LoginForm / PricingPage 均经 runExtensionConnectFromWebsite', () => {
    const authCallback = readWebsite('components/AuthCallback.vue')
    const loginForm = readWebsite('components/LoginForm.vue')
    const pricing = readWebsite('components/PricingPage.vue')

    for (const [name, src] of [
      ['AuthCallback.vue', authCallback],
      ['LoginForm.vue', loginForm],
      ['PricingPage.vue', pricing]
    ] as const) {
      expect(src, name).toContain('runExtensionConnectFromWebsite')
      expect(src, name).not.toContain('registerAndHandoffDeviceToExtension')
      expect(src, name).not.toContain('registerDeviceFromWebsite')
    }
  })

  it('registerDeviceFromWebsite 生产调用点仅 extension-auth-handoff', () => {
    const handoff = readWebsite('services/extension-auth-handoff.ts')
    const runConnect = readWebsite('services/run-extension-connect.ts')
    expect(handoff).toContain('registerDeviceFromWebsite')
    expect(runConnect).not.toContain('registerDeviceFromWebsite')
    expect(runConnect).toContain('registerAndHandoffDeviceToExtension')
  })
})
