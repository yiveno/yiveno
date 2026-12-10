/**
 * SET_MCP_READ_ONLY 源码契约：须走 requireAccessToken（含 device token），不得只读 getAuthSession。
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const handlerPath = resolve(import.meta.dirname, './account-sync-handler.ts')

describe('handleSetMcpReadOnly 源码契约', () => {
  it('函数体用 requireAccessToken，不用 getAuthSession 判登录', () => {
    const source = readFileSync(handlerPath, 'utf8')
    const start = source.indexOf('export async function handleSetMcpReadOnly')
    expect(start).toBeGreaterThanOrEqual(0)
    const nextExport = source.indexOf('\nexport async function', start + 1)
    const body = source.slice(start, nextExport > 0 ? nextExport : undefined)
    expect(body).toContain('requireAccessToken')
    expect(body).not.toContain('getAuthSession')
    expect(body).toContain('putMcpReadOnlyRemote')
    expect(body).toContain("reason: 'not_signed_in'")
  })
})
