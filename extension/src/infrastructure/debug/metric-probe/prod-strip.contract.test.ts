/**
 * 生产空桩契约：真实 dist-prod 断言无中继 URL / 无上报标识 / 无 .map；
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

const RELAY_NEEDLE = 'yiveno-probe-relay'
const REPORT_MARKERS = [
  'DEV_PROBE_SAMPLE',
  'metricProbe.reportQueue',
  'PROBE_RELAY_URL',
  'error-fingerprint',
  'warn-fingerprint',
  'link-failure-rate',
  'sync-backlog',
  'metricProbe.linkFailureRate',
  'bridge-corroboration',
  'lastBridgeCorroborationDecision',
  'selection-gesture'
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

describe('metric-probe 生产空桩契约', () => {
  it('prod-dev-stubs 清单含 runtime/handler 空桩', () => {
    const stubRels = new Set(PROD_DEV_STUBS.map(s => s.stubRel))
    expect(stubRels.has('infrastructure/debug/metric-probe/runtime.prod-stub.ts')).toBe(true)
    expect(stubRels.has('infrastructure/debug/metric-probe/handler.prod-stub.ts')).toBe(true)
  })

  it.skipIf(!hasDistProd())(
    'dist-prod：无中继 URL / 无上报标识 / 无 .map（缺产物本地 skip；CI 由 YIVENO_REQUIRE_DIST_PROD 强约束）',
    () => {
      const files = walkFiles(DIST_PROD_ROOT)
      const maps = files.filter(f => f.endsWith('.map'))
      expect(maps, 'dist-prod 不得含 .map').toEqual([])

      const textFiles = files.filter(f => /\.(js|mjs|css|html|json)$/.test(f))
      for (const file of textFiles) {
        const text = readFileSync(file, 'utf8')
        expect(text.includes(RELAY_NEEDLE), `${file} 含中继 URL`).toBe(false)
        for (const marker of REPORT_MARKERS) {
          expect(text.includes(marker), `${file} 含 ${marker}`).toBe(false)
        }
      }
    }
  )
})
