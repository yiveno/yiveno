/**
 * 批 D 补批 2：GoTrue 匿名被动接通已退役；入口为 no-op。
 */
import { describe, expect, it } from 'vitest'

import { maybePassiveConnectWebsiteAccount } from '@/background/handlers/account-sync-handler'

describe('maybePassiveConnectWebsiteAccount', () => {
  it('批 D：被动接通 no-op（不抛）', async () => {
    await expect(maybePassiveConnectWebsiteAccount()).resolves.toBeUndefined()
  })
})
