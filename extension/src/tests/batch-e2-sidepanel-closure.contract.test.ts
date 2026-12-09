/**
 * Batch E2：Side Panel 首帧静态闭包契约（递归 assets + sourcemap）。
 * 禁止 application 后端 / IndexedDB 打开 / Zod 运行时进入首帧。
 */

import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { collectSidepanelFirstFrameClosure } from '@/tests/sidepanel-first-frame-closure'

const distRoot = resolve(__dirname, '../../../dist')
const hasDist = existsSync(resolve(distRoot, 'sidepanel.js'))

describe.skipIf(!hasDist)('Batch E2 sidepanel 首帧闭包契约', () => {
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

    expect(application, `application 仍在首帧：\n${application.join('\n')}`).toEqual([])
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
})
