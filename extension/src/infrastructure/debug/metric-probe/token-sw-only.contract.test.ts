/**
 * 静态断言：写令牌仅 SW 模块读写；页侧 / Probe Console 不得直接读 storage 键。
 */
import { readFileSync, readdirSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { PROBE_WRITE_TOKEN_STORAGE_KEY } from '@/infrastructure/debug/metric-probe/storage-keys'

const EXT_SRC = resolve(import.meta.dirname, '../../..')
const PROBE_PKG_CONSOLE = resolve(
  import.meta.dirname,
  '../../../../../packages/yiveno-probe/src/console'
)

function listTsFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const p = resolve(dir, name.name)
    if (name.isDirectory()) {
      if (name.name === 'node_modules' || name.name === 'dist') {
        continue
      }
      out.push(...listTsFiles(p))
    } else if (/\.(ts|vue)$/.test(name.name) && !name.name.endsWith('.test.ts')) {
      out.push(p)
    }
  }
  return out
}

describe('写令牌仅 SW 读 · 静态契约', () => {
  it('storage key 字面仅出现在 metric-probe 令牌/上报模块', () => {
    const key = PROBE_WRITE_TOKEN_STORAGE_KEY
    const allowed = new Set([
      resolve(import.meta.dirname, 'write-token.ts'),
      resolve(import.meta.dirname, 'storage-keys.ts'),
      resolve(import.meta.dirname, 'token-sw-only.contract.test.ts')
    ])
    const hits: string[] = []
    for (const file of listTsFiles(EXT_SRC)) {
      const text = readFileSync(file, 'utf8')
      if (!text.includes(key) && !text.includes('metricProbe.writeToken')) {
        continue
      }
      if (!allowed.has(file) && !file.includes('/metric-probe/')) {
        hits.push(file)
      }
    }
    // pages / content 不得引用令牌键
    const pageHits = hits.filter(
      f => f.includes('/pages/') || f.includes('/content/') || f.includes('/ui/')
    )
    expect(pageHits).toEqual([])
  })

  it('Probe Console 不直接读 writeToken storage 键', () => {
    const key = PROBE_WRITE_TOKEN_STORAGE_KEY
    for (const file of listTsFiles(PROBE_PKG_CONSOLE)) {
      const text = readFileSync(file, 'utf8')
      expect(text.includes(key)).toBe(false)
      expect(text.includes('metricProbe.writeToken')).toBe(false)
      // 禁止页侧 chrome.storage 直读令牌袋
      expect(text).not.toMatch(/storage\.local\.get\([^)]*writeToken/)
    }
  })

  it('write-token / reporter 源码不含 console 打印令牌', () => {
    for (const name of ['write-token.ts', 'reporter.ts']) {
      const text = readFileSync(resolve(import.meta.dirname, name), 'utf8')
      expect(text).not.toMatch(/console\.(log|info|debug|warn|error)\([^)]*token/i)
      expect(text).not.toMatch(/logger\.\w+\([^)]*token/i)
    }
  })
})
