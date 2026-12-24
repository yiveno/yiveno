/**
 * 生产剔除契约：DEV embedding 快照 schema / 入口标记不得进生产构建。
 * 本地无 dist-prod 可 skip；CI 设 YIVENO_REQUIRE_DIST_PROD=1 无产物则红。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { DEV_EMBEDDING_SNAPSHOT_SCHEMA } from '@/infrastructure/debug/probe/assemble-dev-embedding-snapshot'
import {
  assertDistProdPresentWhenRequired,
  DIST_PROD_ROOT,
  hasDistProd
} from '@/tests/prod-strip-dist-prod'

assertDistProdPresentWhenRequired()

const SCHEMA_MARKER = DEV_EMBEDDING_SNAPSHOT_SCHEMA
const ENTRY_MARKERS = [
  SCHEMA_MARKER,
  'exportDevEmbeddingSnapshot',
  'assembleDevEmbeddingSnapshot',
  'registerDevEmbeddingSnapshotExporter',
  'yiveno-dev-embedding-snapshot-'
] as const

function walkFiles(dir: string): string[] {
  if (!hasDistProd()) {
    return []
  }
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const p = resolve(dir, name)
    const st = statSync(p)
    if (st.isDirectory()) {
      out.push(...walkFiles(p))
    } else {
      out.push(p)
    }
  }
  return out
}

describe('DEV embedding 快照 · 生产剔除契约（源码）', () => {
  it('vite 仅非 production 纳入 probe-console 入口', () => {
    const build = readFileSync(resolve(import.meta.dirname, '../../../../vite/build.ts'), 'utf8')
    expect(build).toMatch(/includeProbeConsole\s*=\s*mode\s*!==\s*['"]production['"]/)
    const options = readFileSync(
      resolve(import.meta.dirname, '../../../../vite/build-options.ts'),
      'utf8'
    )
    expect(options).toMatch(/if\s*\(\s*options\.includeProbeConsole\s*\)/)
    expect(options).toMatch(/probe_console/)
  })

  it('挂载壳注册导出前守卫 import.meta.env.DEV', () => {
    const main = readFileSync(
      resolve(import.meta.dirname, '../../../dev/probe-console/main.ts'),
      'utf8'
    )
    expect(main).toContain('import.meta.env.DEV')
    expect(main).toMatch(/registerDevEmbeddingSnapshotExporter/)
    expect(main).toMatch(/exportDevEmbeddingSnapshot/)
  })

  it('导出实现入口再守卫 import.meta.env.DEV；schema 字面在 assemble 模块', () => {
    const exportFile = readFileSync(
      resolve(import.meta.dirname, 'export-dev-embedding-snapshot.ts'),
      'utf8'
    )
    expect(exportFile).toMatch(/if\s*\(\s*!import\.meta\.env\.DEV\s*\)/)
    expect(exportFile).toContain('DEV_EMBEDDING_SNAPSHOT_SCHEMA')
    const assemble = readFileSync(
      resolve(import.meta.dirname, 'assemble-dev-embedding-snapshot.ts'),
      'utf8'
    )
    expect(assemble).toContain(SCHEMA_MARKER)
  })
})

describe('DEV embedding 快照 · 生产剔除契约（dist-prod）', () => {
  it.skipIf(!hasDistProd())('dist-prod：无 schema / 导出入口标记 / probe-console.html', () => {
    const files = walkFiles(DIST_PROD_ROOT)
    expect(
      files.some(f => f.endsWith('probe-console.html')),
      'dist-prod 不得含 probe-console.html'
    ).toBe(false)

    const textFiles = files.filter(f => /\.(js|mjs|css|html|json)$/.test(f))
    for (const file of textFiles) {
      const text = readFileSync(file, 'utf8')
      for (const marker of ENTRY_MARKERS) {
        expect(text.includes(marker), `${file} 含 ${marker}`).toBe(false)
      }
    }
  })
})
