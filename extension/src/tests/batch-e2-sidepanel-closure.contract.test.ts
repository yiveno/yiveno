/**
 * Batch E2：Side Panel 首帧静态闭包契约（递归 assets + sourcemap）。
 * 禁止 application 后端 / IndexedDB 打开 / Zod 运行时进入首帧。
 */

import { existsSync, readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { collectSidepanelFirstFrameClosure } from '@/tests/sidepanel-first-frame-closure'

const distRoot = resolve(__dirname, '../../../dist')
const sidepanelPath = resolve(distRoot, 'sidepanel.js')
const hasDist = existsSync(sidepanelPath)
const requireDist = process.env.YIVENO_REQUIRE_DIST === '1'

if (requireDist && !hasDist) {
  throw new Error('YIVENO_REQUIRE_DIST=1 但 dist/sidepanel.js 缺失（CI 构建后须存在）')
}

/**
 * 首帧 sidepanel.js gzip 预算：2026-12-10 实测 107651，+20% ≈ 130000。
 * 与 batch-e-dist-bundle 同口径，防首帧闭包膨胀。
 *
 * 仅 YIVENO_REQUIRE_DIST=1 时跑（CI 构建后显式步骤）：本地常驻 watch 的 development
 * dist 在配置热更新前可能把 i18n 与 Zod 错打进同一 schemas-*，误红且 Agent 禁重启 watch。
 * 分包见 extension/vite/build-options.ts manualChunks（extension-i18n-lite / zod）。
 */
const SIDEPANEL_FIRST_FRAME_GZIP_BUDGET_BYTES = 130_000

describe.skipIf(!hasDist || !requireDist)('Batch E2 sidepanel 首帧闭包契约', () => {
  it('静态闭包无 application / IndexedDB open / Zod 运行时', () => {
    const report = collectSidepanelFirstFrameClosure(distRoot)
    expect(report).not.toBeNull()
    if (!report) {
      return
    }

    const application = report.files.flatMap(file =>
      file.applicationSources.map(source => `${file.relativePath} ← ${source}`)
    )
    const indexeddb = report.files.flatMap(file =>
      file.indexeddbSources.map(source => `${file.relativePath} ← ${source}`)
    )
    const zodFiles = report.files.filter(file => file.hasZodRuntime)
    const idbOpenFiles = report.files.filter(file => file.hasIndexedDbOpen)
    const appParents = [
      ...new Set(
        report.files
          .filter(file => file.applicationSources.length > 0)
          .map(file => {
            const parent = report.staticImporter[file.relativePath]
            return parent ? `${parent} → ${file.relativePath}` : `(entry) ${file.relativePath}`
          })
      )
    ]

    expect(
      application,
      `application 仍在首帧：\n静态边：\n${appParents.join('\n')}\n来源：\n${application.join('\n')}`
    ).toEqual([])
    expect(indexeddb, `indexeddb 仍在首帧：\n${indexeddb.join('\n')}`).toEqual([])
    expect(
      zodFiles.map(file => file.relativePath),
      'Zod 运行时仍在首帧'
    ).toEqual([])
    expect(
      idbOpenFiles.map(file => file.relativePath),
      'indexedDB.open / indexedDBManager 仍在首帧'
    ).toEqual([])
  })

  it('sidepanel 首帧入口 gzip 字节不超过预算', () => {
    const gz = gzipSync(readFileSync(sidepanelPath), { level: 9 })
    expect(
      gz.byteLength,
      `sidepanel first-frame gzip=${gz.byteLength} 超预算 ${SIDEPANEL_FIRST_FRAME_GZIP_BUDGET_BYTES}`
    ).toBeLessThanOrEqual(SIDEPANEL_FIRST_FRAME_GZIP_BUDGET_BYTES)
  })
})
