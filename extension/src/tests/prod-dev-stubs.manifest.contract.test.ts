/**
 * prod-stub 单清单契约：清单集 = 磁盘 stub 集 = vite 生产 alias 集（差集为空）。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { PROD_DEV_STUBS, prodDevStubRelSet } from '../../vite/prod-dev-stubs.manifest'

const SRC_DIR = resolve(import.meta.dirname, '..')
const EXT_ROOT = resolve(SRC_DIR, '..')

function walkProdStubs(dir: string): string[] {
  if (!existsSync(dir)) {
    return []
  }
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const abs = join(dir, name)
    const st = statSync(abs)
    if (st.isDirectory()) {
      out.push(...walkProdStubs(abs))
      continue
    }
    if (name.endsWith('.prod-stub.ts')) {
      out.push(relative(SRC_DIR, abs).split('\\').join('/'))
    }
  }
  return out
}

describe('prod-dev-stubs 单清单', () => {
  it('清单 8 条且字段齐全', () => {
    expect(PROD_DEV_STUBS).toHaveLength(8)
    for (const row of PROD_DEV_STUBS) {
      expect(row.alias.startsWith('@/')).toBe(true)
      expect(row.stubRel.endsWith('.prod-stub.ts')).toBe(true)
      expect(row.knipEntry.startsWith('src/')).toBe(true)
      expect(row.exclude).toBe('vite-alias')
      expect(existsSync(join(SRC_DIR, row.stubRel)), row.stubRel).toBe(true)
    }
  })

  it('清单 stub 集 = 磁盘 *.prod-stub.ts 集（差集空）', () => {
    const listed = prodDevStubRelSet()
    const onDisk = new Set(walkProdStubs(SRC_DIR))
    const onlyListed = [...listed].filter(p => !onDisk.has(p)).sort()
    const onlyDisk = [...onDisk].filter(p => !listed.has(p)).sort()
    expect({ onlyListed, onlyDisk }, '清单与磁盘 stub 差集须空').toEqual({
      onlyListed: [],
      onlyDisk: []
    })
  })

  it('vite.config 生产 alias 由清单驱动（无手写 stub 路径）', () => {
    const vite = readFileSync(join(EXT_ROOT, 'vite.config.ts'), 'utf8')
    expect(vite).toContain("from './vite/prod-dev-stubs.manifest'")
    expect(vite).toContain('PROD_DEV_STUBS.map')
    for (const row of PROD_DEV_STUBS) {
      expect(vite.includes(row.stubRel), `vite 不应再手写 ${row.stubRel}`).toBe(false)
    }
  })
})
