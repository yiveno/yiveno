/**
 * Side Panel 首帧静态 import 闭包扫描（读 dist + sourcemap）。
 * 契约测试与本地体积汇报共用。
 */

import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'

export type SidepanelClosureReport = {
  entryPath: string
  /** 首帧静态闭包（entry + 递归静态 import 的 assets）gzip 字节合计 */
  totalGzipBytes: number
  files: Array<{
    relativePath: string
    gzipBytes: number
    hasZodRuntime: boolean
    hasIndexedDbOpen: boolean
    applicationSources: string[]
    indexeddbSources: string[]
    zodSources: string[]
  }>
  /** 静态边 child→parent（仅排障；契约断言仍看 files） */
  staticImporter: Record<string, string>
}

function normalizeSource(source: string): string {
  const srcIdx = source.lastIndexOf('/src/')
  if (srcIdx >= 0) {
    return `src/${source.slice(srcIdx + '/src/'.length)}`
  }
  const nmIdx = source.lastIndexOf('/node_modules/')
  if (nmIdx >= 0) {
    return `node_modules/${source.slice(nmIdx + '/node_modules/'.length)}`
  }
  return source
}

function collectStaticAssetImports(jsText: string): string[] {
  const out = new Set<string>()
  for (const match of jsText.matchAll(/from\s*["'](\.\/assets\/[^"']+)["']/g)) {
    out.add(match[1]!.replace(/^\.\//, ''))
  }
  for (const match of jsText.matchAll(/from\s*["'](\.\.\/assets\/[^"']+)["']/g)) {
    out.add(match[1]!.replace(/^\.\.\//, ''))
  }
  return [...out]
}

function analyzeBundleFile(
  absPath: string,
  relativePath: string
): SidepanelClosureReport['files'][number] {
  const bytes = readFileSync(absPath)
  const text = bytes.toString('utf8')
  const mapPath = `${absPath}.map`
  const sources = existsSync(mapPath)
    ? ((JSON.parse(readFileSync(mapPath, 'utf8')) as { sources?: string[] }).sources ?? []).map(
        normalizeSource
      )
    : []

  return {
    relativePath,
    gzipBytes: gzipSync(bytes).length,
    // 不可混淆证据：$Zod 运行时标记 / indexedDB.open 字面 / sourcemap 路径
    hasZodRuntime: text.includes('$Zod') || sources.some(s => /node_modules\/zod\//.test(s)),
    hasIndexedDbOpen: /\bindexedDB\.open\b/.test(text) || text.includes('indexedDBManager'),
    applicationSources: sources.filter(s => s.includes('src/application/')),
    indexeddbSources: sources.filter(s => s.includes('src/infrastructure/indexeddb/')),
    zodSources: sources.filter(s => /node_modules\/zod\//.test(s))
  }
}

/** 从 dist/sidepanel.js 递归收集静态 import 闭包并汇总。 */
export function collectSidepanelFirstFrameClosure(distRoot: string): SidepanelClosureReport | null {
  const entryPath = resolve(distRoot, 'sidepanel.js')
  if (!existsSync(entryPath)) {
    return null
  }

  const queue = ['sidepanel.js']
  const seen = new Set<string>()
  const files: SidepanelClosureReport['files'] = []
  /** child → parent：首个发现该静态边的父文件（排障用） */
  const staticImporter = new Map<string, string>()

  while (queue.length > 0) {
    const relativePath = queue.shift()!
    if (seen.has(relativePath)) {
      continue
    }
    seen.add(relativePath)
    const absPath = resolve(distRoot, relativePath)
    if (!existsSync(absPath)) {
      continue
    }
    const analyzed = analyzeBundleFile(absPath, relativePath)
    files.push(analyzed)
    const text = readFileSync(absPath, 'utf8')
    const baseDir = dirname(relativePath)
    for (const asset of collectStaticAssetImports(text)) {
      const next =
        asset.startsWith('assets/') || asset.startsWith('../')
          ? asset.replace(/^\.\.\//, '')
          : resolve(baseDir, asset).replace(/^\.\//, '')
      const normalized = next.replace(/\\/g, '/')
      if (!seen.has(normalized)) {
        staticImporter.set(normalized, relativePath)
        queue.push(normalized)
      }
    }
  }

  return {
    entryPath,
    totalGzipBytes: files.reduce((sum, file) => sum + file.gzipBytes, 0),
    files,
    staticImporter: Object.fromEntries(staticImporter)
  }
}
