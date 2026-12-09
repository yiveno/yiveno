/**
 * Batch E/E2：构建产物断言（有 dist 才跑）。
 * E2：递归首帧闭包见 batch-e2-sidepanel-closure.contract.test.ts。
 * 本文件保留 content 包与旧单文件烟雾断言。
 */

import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const distRoot = resolve(__dirname, '../../../dist')
const sidepanelPath = resolve(distRoot, 'sidepanel.js')
const contentPath = resolve(distRoot, 'content-selection-toolbar.js')

const hasDist = existsSync(sidepanelPath) && existsSync(contentPath)

describe.skipIf(!hasDist)('Batch E dist 产物契约', () => {
  it('content-selection-toolbar.js 不含 Zod 运行时与 resolveCaptureEcho 实现', () => {
    const text = readFileSync(contentPath, 'utf8')
    expect(text).not.toContain('$Zod')
    expect(text).not.toContain('CAPTURE_ECHO_VAULT_QUERY_MAX_TERMS')
    expect(text).not.toContain('parseRecallClue')
  })
})
