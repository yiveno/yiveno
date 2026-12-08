/**
 * Batch E：构建产物断言（有 dist 才跑；CI/本地 build 后生效）。
 * sidepanel 首帧 entry 不含 IndexedDB / Recall 后端 / 画像 generate 符号；
 * content-selection-toolbar 不含 zod 运行时与 resolveCaptureEcho 实现痕迹。
 */

import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const distRoot = resolve(__dirname, '../../../dist')
const sidepanelPath = resolve(distRoot, 'sidepanel.js')
const contentPath = resolve(distRoot, 'content-selection-toolbar.js')

const hasDist = existsSync(sidepanelPath) && existsSync(contentPath)

describe.skipIf(!hasDist)('Batch E dist 产物契约', () => {
  it('sidepanel.js 首帧不含画像 generate / IndexedDB manager / clue LLM completer', () => {
    const text = readFileSync(sidepanelPath, 'utf8')
    expect(text).not.toContain('generatePortraitClusters')
    expect(text).not.toContain('generatePortraitNarrative')
    expect(text).not.toContain('indexedDBManager')
    expect(text).not.toContain('getClueLlmCompleter')
  })

  it('content-selection-toolbar.js 不含 Zod 运行时与 resolveCaptureEcho 实现', () => {
    const text = readFileSync(contentPath, 'utf8')
    expect(text).not.toContain('$Zod')
    expect(text).not.toContain('CAPTURE_ECHO_VAULT_QUERY_MAX_TERMS')
    expect(text).not.toContain('parseRecallClue')
  })
})
