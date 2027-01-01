/**
 * Batch E/E2：构建产物断言（有 dist 才跑；CI 设 YIVENO_REQUIRE_DIST=1 无 dist 则失败）。
 * E2：递归首帧闭包见 batch-e2-sidepanel-closure.contract.test.ts。
 * 本文件保留 content 包与旧单文件烟雾断言 + gzip 字节预算。
 */

import { existsSync, readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const distRoot = resolve(__dirname, '../../../dist')
const sidepanelPath = resolve(distRoot, 'sidepanel.js')
const contentPath = resolve(distRoot, 'content-selection-toolbar.js')

const hasDist = existsSync(sidepanelPath) && existsSync(contentPath)
const requireDist = process.env.YIVENO_REQUIRE_DIST === '1'

if (requireDist && !hasDist) {
  throw new Error(
    'YIVENO_REQUIRE_DIST=1 但 dist/sidepanel.js 或 content-selection-toolbar.js 缺失（CI 构建后须存在）'
  )
}

/**
 * gzip 字节预算（compresslevel=9）：
 * 2026-12-10 本机 dist 实测 sidepanel=107651 / content=43733；
 * 2026-12-20 含图选区序列化入 content 后实测 content≈57988；
 * 2026-12-25 agent-friendly 切分后 content≈71157；sidepanel 预算仍 130000；
 * 2026-12-25 content 预算收回：现值 71157 +约 10% 余量 → 78000（原 85000）；
 * 2026-12-28 划选入账仪式入 content 后实测 ≈80342 +约 10% → 89000；
 * 2027-01-02 捕获侧原位锚点（5-101-4）入 content 后实测 ≈90533 +约 10% → 100000。
 */
const SIDEPANEL_GZIP_BUDGET_BYTES = 130_000
const CONTENT_GZIP_BUDGET_BYTES = 100_000

describe.skipIf(!hasDist)('Batch E dist 产物契约', () => {
  it('content-selection-toolbar.js 不含 Zod 运行时与 resolveCaptureEcho 实现', () => {
    const text = readFileSync(contentPath, 'utf8')
    expect(text).not.toContain('$Zod')
    expect(text).not.toContain('CAPTURE_ECHO_VAULT_QUERY_MAX_TERMS')
    expect(text).not.toContain('parseRecallClue')
  })

  it('content-selection-toolbar.js gzip 字节不超过预算', () => {
    const gz = gzipSync(readFileSync(contentPath), { level: 9 })
    expect(
      gz.byteLength,
      `content gzip=${gz.byteLength} 超预算 ${CONTENT_GZIP_BUDGET_BYTES}`
    ).toBeLessThanOrEqual(CONTENT_GZIP_BUDGET_BYTES)
  })

  it('sidepanel.js gzip 字节不超过预算', () => {
    const gz = gzipSync(readFileSync(sidepanelPath), { level: 9 })
    expect(
      gz.byteLength,
      `sidepanel gzip=${gz.byteLength} 超预算 ${SIDEPANEL_GZIP_BUDGET_BYTES}`
    ).toBeLessThanOrEqual(SIDEPANEL_GZIP_BUDGET_BYTES)
  })
})
