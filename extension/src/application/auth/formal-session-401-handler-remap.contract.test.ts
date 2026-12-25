/**
 * P1-14：正式会话 401 统一 remap — 对账 7 个 handler catch 入口。
 * 源码静态契约：各 handler 在 catch 路径须调用 maybeEnqueueFormalSession401Remap。
 */

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const EXTENSION_SRC = resolve(__dirname, '../..')

/** 须在 catch 内统一 remap 的 7 个 handler 文件（对账闭集）。 */
const HANDLER_FILES_REQUIRING_401_REMAP = [
  'background/handlers/account-devices-handlers.ts', // LIST / RENAME / REVOKE / BILLING
  'background/handlers/account-preferred-name-handlers.ts', // UPDATE_PREFERRED_NAME
  'background/handlers/account-mcp-handlers.ts', // SET_MCP_READ_ONLY
  'background/handlers/account-sync-replace-handlers.ts', // REPLACE_LOCAL / REPLACE_REMOTE
  'background/handlers/account-sync-status-handlers.ts', // GET_SYNC_STATUS 远端
  'background/handlers/account-sync-incremental-run-handlers.ts', // 增量 pull/push
  'application/sync/asset-auth-linkage.ts' // Asset 通道 401
] as const

describe('formal-session-401 handler remap · P1-14 对账', () => {
  it('闭集 7 入口均 import 且调用 maybeEnqueueFormalSession401Remap', () => {
    for (const relative of HANDLER_FILES_REQUIRING_401_REMAP) {
      const source = readFileSync(resolve(EXTENSION_SRC, relative), 'utf8')
      expect(source, relative).toContain('maybeEnqueueFormalSession401Remap')
      expect(source, `${relative} 须实际调用`).toMatch(
        /await\s+maybeEnqueueFormalSession401Remap\s*\(/
      )
    }
  })

  it('devices handler：LIST/RENAME/REVOKE/BILLING 四 catch 均 remap', () => {
    const source = readFileSync(
      resolve(EXTENSION_SRC, 'background/handlers/account-devices-handlers.ts'),
      'utf8'
    )
    const calls = source.match(/await\s+maybeEnqueueFormalSession401Remap\s*\(/g) ?? []
    expect(calls.length).toBeGreaterThanOrEqual(4)
  })
})
