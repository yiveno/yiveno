/**
 * ACK_PRIVACY_NOTICE：registry ↔ message-map ↔ background-client 路由真扫描。
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const REPO_ROOT = resolve(import.meta.dirname, '../../../..')
const EXT_SRC = resolve(import.meta.dirname, '../..')

const ACK_PRIVACY_NOTICE = 'ACK_PRIVACY_NOTICE'

function parseRegistryTypes(): string[] {
  const text = readFileSync(
    resolve(REPO_ROOT, 'docs/engineering/background-message-types.registry'),
    'utf8'
  )
  return text
    .split('\n')
    .map(line => line.trim())
    .filter(line => line.length > 0 && !line.startsWith('#'))
}

describe('ACK_PRIVACY_NOTICE 路由契约', () => {
  const registry = parseRegistryTypes()
  const messageMap = readFileSync(resolve(EXT_SRC, 'background/message-map.ts'), 'utf8')
  const backgroundClient = readFileSync(
    resolve(EXT_SRC, 'infrastructure/messaging/background-client.ts'),
    'utf8'
  )
  const accountSyncMessages = readFileSync(
    resolve(EXT_SRC, 'core/messaging/account-sync-messages.ts'),
    'utf8'
  )

  it('registry / message-map / schema / client 均含 ACK_PRIVACY_NOTICE', () => {
    expect(registry).toContain(ACK_PRIVACY_NOTICE)
    expect(messageMap).toMatch(
      new RegExp(`ACK_PRIVACY_NOTICE\\s*:\\s*entry\\(\\s*'${ACK_PRIVACY_NOTICE}'`)
    )
    expect(accountSyncMessages).toContain(`type: '${ACK_PRIVACY_NOTICE}'`)
    expect(backgroundClient).toContain(`callBackground('${ACK_PRIVACY_NOTICE}'`)
  })
})
