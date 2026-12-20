/**
 * design-tokens：css/ 下每个文件必须在 package.json exports 有同构条目
 *（含 style，供 Vite/postcss @import 条件解析）。
 */
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const pkgRoot = resolve(import.meta.dirname, '../../../packages/design-tokens')
const cssDir = resolve(pkgRoot, 'css')
const pkgJsonPath = resolve(pkgRoot, 'package.json')

describe('design-tokens css exports 契约', () => {
  it('每个 css 文件都有 exports 条目，且含 style/import/require/default', () => {
    const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8')) as {
      exports: Record<string, Record<string, string> | string>
    }
    const cssFiles = readdirSync(cssDir)
      .filter(name => name.endsWith('.css'))
      .sort()
    expect(cssFiles.length).toBeGreaterThan(0)

    for (const file of cssFiles) {
      const exportKey = `./css/${file}`
      const entry = pkg.exports[exportKey]
      expect(entry, `缺少 exports["${exportKey}"]`).toBeTruthy()
      expect(typeof entry).toBe('object')
      const map = entry as Record<string, string>
      const target = `./css/${file}`
      expect(map.style, `${exportKey} 缺 style（postcss 条件）`).toBe(target)
      expect(map.import).toBe(target)
      expect(map.require).toBe(target)
      expect(map.default).toBe(target)
    }
  })
})
