/**
 * MV3 Service Worker 禁止动态 import()（HTML 规范）。
 * 机械扫描 background 生产源 + src/application 全部生产 ts，防 SW 可达路径回归。
 *
 * 枚举（2026-12-15 · 扩围前命中 → 处置）：
 * | 文件:行 | 分类 | 处置 |
 * | --- | --- | --- |
 * | application/memory/excerpt-media-repair-service.ts:406 | SW 可达（memory-handler） | 改静态 import MEMORY_MEDIA_SOFT_QUOTA_BYTES |
 * | application/memory/excerpt-media-repair-service.ts:425 | SW 可达（memory-handler） | 改静态 import pagePreviewRepository |
 * | application/capture/chrome-bookmark-bulk-import.ts:248 | SW 可达（清库/重导入） | 抽 chrome-bookmark-repair-session-gate 破环后静态 import |
 * | application/vault/vault-keyword-search.ts:22 | SW 可达（类型位 inline import()） | 改顶层 import type VaultChromeBookmarkLeaf |
 * | application/auth/device-invalid-remap.ts（自 infrastructure/auth 迁入） | SW 可达 | 动态 import → 静态 import flush/remap |
 *
 * 纯页面 allowlist：当前为空。新增动态 import 仅当确认非 SW 可达时，
 * 按确切相对路径加入 DYNAMIC_IMPORT_ALLOWLIST，并在本注释写明为何纯页面、由谁调用。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

import { describe, expect, it } from 'vitest'

/** 本文件在 extension/src/background/；上两级 = extension 根。 */
const EXTENSION_ROOT = join(import.meta.dirname, '../..')
const BACKGROUND_ROOT = join(EXTENSION_ROOT, 'src/background')
const APPLICATION_ROOT = join(EXTENSION_ROOT, 'src/application')

/**
 * 纯页面 / 非 SW 可达的确切相对路径（相对 extension 根，posix）。
 * 空 = 无豁免；扩围后生产命中已全部改为静态或抽边界。
 */
const DYNAMIC_IMPORT_ALLOWLIST = new Set<string>([
  // 例：'src/application/foo/page-only.ts' — 仅 pages/X 调用；SW 消息链不经此文件
])

/** 去掉块注释 / 行注释（粗切；够拦生产动态 import）。 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '\n').replace(/(^|[^:])\/\/.*$/gm, '$1')
}

/**
 * 去掉字符串 / 模板字面量，保留长度占位，避免字面量内的 `import(` 误报。
 * 模板插值 `${...}` 内仍参与扫描（可能含真动态 import）。
 */
function stripStringLiterals(source: string): string {
  let out = ''
  let i = 0
  while (i < source.length) {
    const ch = source[i]
    if (ch === "'" || ch === '"') {
      const quote = ch
      out += ' '
      i++
      while (i < source.length) {
        if (source[i] === '\\') {
          out += '  '
          i += 2
          continue
        }
        if (source[i] === quote) {
          out += ' '
          i++
          break
        }
        out += ' '
        i++
      }
      continue
    }
    if (ch === '`') {
      out += ' '
      i++
      while (i < source.length) {
        if (source[i] === '\\') {
          out += '  '
          i += 2
          continue
        }
        if (source[i] === '`') {
          out += ' '
          i++
          break
        }
        if (source[i] === '$' && source[i + 1] === '{') {
          out += '  '
          i += 2
          let depth = 1
          while (i < source.length && depth > 0) {
            const c = source[i]
            if (c === '{') depth++
            else if (c === '}') depth--
            if (depth > 0) out += c
            else out += ' '
            i++
          }
          continue
        }
        out += ' '
        i++
      }
      continue
    }
    out += ch
    i++
  }
  return out
}

/**
 * 找运行时动态 `import(`（含换行）；排除 `typeof import(` 类型查询。
 */
export function findDynamicImportHits(source: string): string[] {
  const code = stripStringLiterals(stripComments(source))
  const hits: string[] = []
  const re = /\bimport\s*\(/g
  for (const match of code.matchAll(re)) {
    const idx = match.index ?? 0
    const before = code.slice(Math.max(0, idx - 16), idx)
    if (/\btypeof\s*$/.test(before)) {
      continue
    }
    hits.push(match[0].replace(/\s+/g, ' '))
  }
  return hits
}

function walkTsFiles(root: string): string[] {
  const out: string[] = []
  function walk(dir: string): void {
    for (const name of readdirSync(dir)) {
      const abs = join(dir, name)
      const st = statSync(abs)
      if (st.isDirectory()) {
        walk(abs)
        continue
      }
      const lower = name.toLowerCase()
      if (!lower.endsWith('.ts') || lower.endsWith('.d.ts')) continue
      if (lower.includes('.test.') || lower.includes('.spec.') || lower.includes('.contract.')) {
        continue
      }
      out.push(abs)
    }
  }
  walk(root)
  return out
}

function scanTargets(): Array<{ rel: string; abs: string }> {
  const files = [...walkTsFiles(BACKGROUND_ROOT), ...walkTsFiles(APPLICATION_ROOT)]
  return files.map(abs => ({
    abs,
    rel: relative(EXTENSION_ROOT, abs).replaceAll('\\', '/')
  }))
}

describe('SW 禁止动态 import 契约', () => {
  it('红灯：各种 import( 形态被检出；注释与字符串字面量不误报', () => {
    const red = `
      await import('@/a')
      void import ( '@/b' )
      const m = import(
        '@/c'
      )
      // await import('@/comment')
      /* await import('@/block') */
      const s = "await import('@/str')"
      const t = \`void import('@/tpl')\`
      type M = typeof import('@/type-only')
    `
    const hits = findDynamicImportHits(red)
    expect(hits.length).toBe(3)
    expect(hits.every(h => h.startsWith('import(') || h.startsWith('import ('))).toBe(true)

    const ok = `
      // import('@/x')
      const msg = "import('@/y')"
      type X = typeof import('@/z')
      import { foo } from '@/static'
    `
    expect(findDynamicImportHits(ok)).toEqual([])
  })

  it('红灯：修复前 excerpt-media-repair-service 两处动态 import 必被检出', () => {
    const legacy = `
      const { MEMORY_MEDIA_SOFT_QUOTA_BYTES } =
        await import('@/infrastructure/indexeddb/memory-media-types')
      const { pagePreviewRepository } =
        await import('@/infrastructure/indexeddb/page-preview-repository')
    `
    expect(findDynamicImportHits(legacy).length).toBe(2)
  })

  it('绿灯：background 与 application 生产源无未豁免动态 import', () => {
    const violations: string[] = []
    for (const { abs, rel } of scanTargets()) {
      if (DYNAMIC_IMPORT_ALLOWLIST.has(rel)) {
        continue
      }
      const source = readFileSync(abs, 'utf8')
      const hits = findDynamicImportHits(source)
      for (const hit of hits) {
        violations.push(`${rel}: ${hit}`)
      }
    }
    expect(violations).toEqual([])
  })
})
