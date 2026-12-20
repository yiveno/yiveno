/**
 * design-tokens：css/ 下每个文件必须在 package.json exports 有同构条目
 *（含 style，供 Vite/postcss @import 条件解析）；js 入口亦须登记。
 */
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const pkgRoot = resolve(import.meta.dirname, '../../../packages/design-tokens')
const cssDir = resolve(pkgRoot, 'css')
const jsDir = resolve(pkgRoot, 'js')
const pkgJsonPath = resolve(pkgRoot, 'package.json')

type PkgExports = Record<string, Record<string, string> | string>

function readPkgExports(): PkgExports {
  const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8')) as { exports: PkgExports }
  return pkg.exports
}

describe('design-tokens css exports 契约', () => {
  it('每个 css 文件都有 exports 条目，且含 style/import/require/default', () => {
    const exportsMap = readPkgExports()
    const cssFiles = readdirSync(cssDir)
      .filter(name => name.endsWith('.css'))
      .sort()
    expect(cssFiles.length).toBeGreaterThan(0)

    for (const file of cssFiles) {
      const exportKey = `./css/${file}`
      const entry = exportsMap[exportKey]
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

  it('B5 新增 ui-utilities.css 与既有 scrollbar 同条件四键', () => {
    const exportsMap = readPkgExports()
    const key = './css/ui-utilities.css'
    const entry = exportsMap[key]
    expect(entry, `缺少 exports["${key}"]`).toBeTruthy()
    const map = entry as Record<string, string>
    const target = './css/ui-utilities.css'
    expect(map).toEqual({
      style: target,
      import: target,
      require: target,
      default: target
    })
    // 与 scrollbar 条件键集合一致（防漏 style）
    const scrollbar = exportsMap['./css/scrollbar.css'] as Record<string, string>
    expect(Object.keys(map).sort()).toEqual(Object.keys(scrollbar).sort())
  })

  it('js/ 入口均有 exports；B5 scroll-jump 指向 js/scroll-jump.ts', () => {
    const exportsMap = readPkgExports()
    const jsFiles = readdirSync(jsDir)
      .filter(name => name.endsWith('.ts'))
      .sort()
    expect(jsFiles.length).toBeGreaterThan(0)

    /** 子路径 → 文件名（无 .ts）；与 package.json 现行约定对齐 */
    const expectedKeys: Record<string, string> = {
      'bind-scrolling-scrollbar.ts': './bind-scrolling-scrollbar',
      'scroll-jump-geometry.ts': './scroll-jump-geometry',
      'scroll-jump.ts': './scroll-jump'
    }

    for (const file of jsFiles) {
      const exportKey = expectedKeys[file]
      expect(exportKey, `js/${file} 未在契约 expectedKeys 登记`).toBeTruthy()
      const entry = exportsMap[exportKey!]
      expect(entry, `缺少 exports["${exportKey}"]（js/${file}）`).toBeTruthy()
      expect(typeof entry).toBe('object')
      const map = entry as Record<string, string>
      const target = `./js/${file}`
      expect(map.import).toBe(target)
      expect(map.default).toBe(target)
    }

    const scrollJump = exportsMap['./scroll-jump'] as Record<string, string>
    expect(scrollJump.import).toBe('./js/scroll-jump.ts')
    expect(scrollJump.default).toBe('./js/scroll-jump.ts')
  })
})
