/**
 * 生产空桩：dist-prod 存在时断言无上报标识；
 * 本地无产物可 skip；CI 设 YIVENO_REQUIRE_DIST_PROD=1 无产物则红。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  assertDistProdPresentWhenRequired,
  DIST_PROD_ROOT,
  hasDistProd
} from '@/tests/prod-strip-dist-prod'

assertDistProdPresentWhenRequired()

const MARKERS = [
  'link-failure-rate',
  'sync-backlog',
  'yiveno.dev.metricProbe.linkFailureRate',
  'hosted-understand'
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

describe('link-failure-rate 生产空桩契约', () => {
  it('runtime 经 metric-probe/runtime 静态安装（禁止 SW 动态 import）', () => {
    const runtime = readFileSync(resolve(import.meta.dirname, '../metric-probe/runtime.ts'), 'utf8')
    expect(runtime).toContain('installLinkFailureRateProbe')
    expect(runtime).not.toMatch(/import\s*\(\s*['"]@\/infrastructure\/debug\/link-failure-rate/)
    expect(runtime).not.toMatch(/import\s*\(\s*['"]@\/dev\/link-failure-rate/)
  })

  it.skipIf(!hasDistProd())('dist-prod：无 link-failure-rate / sync-backlog 上报标识', () => {
    const files = walkFiles(DIST_PROD_ROOT).filter(f => /\.(js|mjs|css|html|json)$/.test(f))
    for (const file of files) {
      const text = readFileSync(file, 'utf8')
      for (const marker of MARKERS) {
        expect(text.includes(marker), `${file} 含 ${marker}`).toBe(false)
      }
    }
  })
})
