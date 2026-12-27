/**
 * 生产空桩：dist-prod 存在时断言无本探针上报标识；
 * 本地无产物可 skip；CI 设 YIVENO_REQUIRE_DIST_PROD=1 无产物则红。
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { PROD_DEV_STUBS } from '../../../../vite/prod-dev-stubs.manifest'
import {
  assertDistProdPresentWhenRequired,
  DIST_PROD_ROOT,
  hasDistProd
} from '@/tests/prod-strip-dist-prod'

assertDistProdPresentWhenRequired()

const MARKERS = [
  'bridge-corroboration',
  'lastBridgeCorroborationDecision',
  'bridgeCorroborationDecisionRing',
  'getBridgeCorroborationDecisionRing',
  'installBridgeCorroborationProbe'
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

describe('bridge-corroboration 生产空桩契约', () => {
  it('prod-dev-stubs 清单含 metric-probe runtime/handler 空桩', () => {
    const stubRels = new Set(PROD_DEV_STUBS.map(s => s.stubRel))
    expect(stubRels.has('infrastructure/debug/metric-probe/runtime.prod-stub.ts')).toBe(true)
    expect(stubRels.has('infrastructure/debug/metric-probe/handler.prod-stub.ts')).toBe(true)
  })

  it('runtime DEV 路径静态安装 bridge-corroboration（禁止 SW 动态 import）', () => {
    const runtime = readFileSync(resolve(import.meta.dirname, '../metric-probe/runtime.ts'), 'utf8')
    expect(runtime).toContain('installBridgeCorroborationProbe')
    expect(runtime).not.toMatch(/import\s*\(\s*['"]@\/infrastructure\/debug\/bridge-corroboration/)
    expect(runtime).not.toMatch(/import\s*\(\s*['"]@\/dev\/bridge-corroboration/)
  })

  it.skipIf(!hasDistProd())('dist-prod：无 bridge-corroboration 上报 / 词集采集标识', () => {
    const files = walkFiles(DIST_PROD_ROOT).filter(f => /\.(js|mjs|css|html|json)$/.test(f))
    for (const file of files) {
      const text = readFileSync(file, 'utf8')
      for (const marker of MARKERS) {
        expect(text.includes(marker), `${file} 含 ${marker}`).toBe(false)
      }
    }
  })
})
