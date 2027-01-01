/**
 * SW 产物图不得含 Vite preload-helper（会碰 document → SW 崩溃）。
 * 改前证据：account-context-service / subscription-service（经 assemble chunk）
 * 动态 import 会注入 __vitePreload；本契约锁定静态化后的产物形态。
 *
 * recall-telemetry-recorder 仅 Side Panel：动态 import store 属页图，不进 SW BFS。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

const EXTENSION_ROOT = join(import.meta.dirname, '../..')
const REPO_ROOT = join(EXTENSION_ROOT, '..')
const DIST_ROOT = join(REPO_ROOT, 'dist')

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '\n').replace(/(^|[^:])\/\/.*$/gm, '$1')
}

/** 解析相对 import 到 dist 根 posix 路径。 */
function resolveDistImport(fromRel: string, spec: string): string {
  const fromDir = fromRel.includes('/') ? fromRel.slice(0, fromRel.lastIndexOf('/')) : ''
  const joined = [fromDir, spec].filter(Boolean).join('/')
  const parts: string[] = []
  for (const part of joined.split('/')) {
    if (part === '.' || part === '') continue
    if (part === '..') {
      parts.pop()
      continue
    }
    parts.push(part)
  }
  return parts.join('/')
}

/** 从 entry 静态 import 闭包 BFS（相对 dist 根的 posix 路径）。 */
function bfsStaticImportGraph(entryRel: string): string[] {
  const seen = new Set<string>()
  const queue = [entryRel]
  while (queue.length > 0) {
    const rel = queue.pop()!
    if (seen.has(rel)) continue
    seen.add(rel)
    const abs = join(DIST_ROOT, rel)
    if (!existsSync(abs)) continue
    const text = readFileSync(abs, 'utf8')
    for (const m of text.matchAll(/\bfrom\s+["'](\.[^"']+)["']/g)) {
      const norm = resolveDistImport(rel, m[1]!)
      if (norm && !seen.has(norm)) queue.push(norm)
    }
  }
  return [...seen]
}

function hasRuntimeDynamicImport(source: string): boolean {
  const code = stripComments(source)
  return /\bimport\s*\(/.test(code)
}

describe('SW 产物：preload-helper 缺席契约', () => {
  it('源：subscription / account-context 无动态 import；recorder 仅页侧动态 import store', () => {
    const sub = readFileSync(
      join(EXTENSION_ROOT, 'src/infrastructure/identity/subscription-service.ts'),
      'utf8'
    )
    const acct = readFileSync(
      join(EXTENSION_ROOT, 'src/infrastructure/data-service/account-context-service.ts'),
      'utf8'
    )
    const recorder = readFileSync(
      join(EXTENSION_ROOT, 'src/infrastructure/analytics/recall-telemetry-recorder.ts'),
      'utf8'
    )
    expect(hasRuntimeDynamicImport(sub)).toBe(false)
    expect(hasRuntimeDynamicImport(acct)).toBe(false)
    expect(recorder).toMatch(
      /await import\('@\/infrastructure\/analytics\/recall-telemetry-store'\)/
    )
    expect(recorder).not.toMatch(/from '@\/infrastructure\/analytics\/recall-telemetry-store'/)
  })

  it('dist/background.js 静态闭包无 preload-helper / __vitePreload / 运行时 import(', () => {
    if (!existsSync(join(DIST_ROOT, 'background.js'))) {
      // quality-check 不 build dist：产物断言 skip；源断言仍强制。
      // 有 dist 时本用例强制；CI 由 build-test Verify dist + 下方显式 vitest 兜底。
      return
    }
    const graph = bfsStaticImportGraph('background.js')
    const preloadFiles = graph.filter(rel => {
      if (!existsSync(join(DIST_ROOT, rel))) return false
      const text = readFileSync(join(DIST_ROOT, rel), 'utf8')
      return (
        rel.includes('preload-helper') ||
        text.includes('__vitePreload') ||
        /preload-helper/.test(text)
      )
    })
    expect(preloadFiles, preloadFiles.join('\n')).toEqual([])

    const dynFiles: string[] = []
    for (const rel of graph) {
      if (rel === 'background.js') {
        // 注释里可提「禁止动态 import」；只扫去注释后的运行时 import(
        const text = stripComments(readFileSync(join(DIST_ROOT, rel), 'utf8'))
        if (/\bimport\s*\(/.test(text)) dynFiles.push(rel)
        continue
      }
      if (!existsSync(join(DIST_ROOT, rel))) continue
      if (hasRuntimeDynamicImport(readFileSync(join(DIST_ROOT, rel), 'utf8'))) {
        dynFiles.push(rel)
      }
    }
    expect(dynFiles, dynFiles.join('\n')).toEqual([])
  })

  it('dist assets 存在时：SW 入口未静态引用 preload-helper 文件名', () => {
    if (!existsSync(join(DIST_ROOT, 'assets'))) return
    const helpers = readdirSync(join(DIST_ROOT, 'assets')).filter(n =>
      n.startsWith('preload-helper-')
    )
    if (helpers.length === 0) return
    const bg = readFileSync(join(DIST_ROOT, 'background.js'), 'utf8')
    for (const h of helpers) {
      expect(bg.includes(h)).toBe(false)
    }
  })
})
