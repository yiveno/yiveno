/**
 * G-GEO-JS：禁 `height: \`${measured}px\`` 估高钉死（虚拟列表实测只喂 spacer）。
 * 已有分面契约（仍保留）：
 * - pages/vault/vault-selection-height.geometry.contract.test.ts
 * - pages/vault/vault-excerpt-titled.geometry.contract.test.ts
 * - pages/vault/type-card-form.geometry.contract.test.ts
 * 其它几何契约族（shell / CLS / scroll-jump / import-modal / …）不在本文件穷举职责。
 * pages 层 JS `style.top`/`style.left` 绝对定位由 eslint no-restricted-syntax 卡（仪式在 content/ui ritual）。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const here = dirname(fileURLToPath(import.meta.url))
const srcRoot = join(here, '..')

const SCAN_DIRS = [join(srcRoot, 'pages'), join(srcRoot, 'ui')]
const SOURCE_EXT = /\.(vue|ts|tsx|js)$/
const TEST_LIKE = /\.(test|spec)\./
const BAN = /height:\s*`\$\{measured\}px`/

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name)
    const st = statSync(abs)
    if (st.isDirectory()) {
      if (name === 'node_modules' || name === 'dist') continue
      walk(abs, out)
      continue
    }
    if (!SOURCE_EXT.test(name) || TEST_LIKE.test(name)) continue
    out.push(abs)
  }
  return out
}

describe('G-GEO-JS · 禁 measured 估高钉死', () => {
  it('pages/ui 生产源无 height: `${measured}px`', () => {
    const hits: string[] = []
    for (const dir of SCAN_DIRS) {
      for (const file of walk(dir)) {
        const text = readFileSync(file, 'utf8')
        if (BAN.test(text)) hits.push(relative(srcRoot, file))
      }
    }
    expect(hits, `命中禁模式: ${hits.join(', ')}`).toEqual([])
  })
})
