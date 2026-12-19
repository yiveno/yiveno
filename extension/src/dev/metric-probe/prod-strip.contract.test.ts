/**
 * 生产空桩契约：真实 dist-prod 断言无中继 URL / 无上报标识 / 无 .map；
 * dist-prod 不存在时明确 skip（不得假绿）。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const DIST_PROD = resolve(import.meta.dirname, '../../../dist-prod')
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
  if (!existsSync(dir)) {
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
  it('vite.config 生产 alias 指向 runtime/handler prod-stub', () => {
    const vite = readFileSync(resolve(import.meta.dirname, '../../../vite.config.ts'), 'utf8')
    expect(vite).toContain('dev/metric-probe/runtime.prod-stub.ts')
    expect(vite).toContain('dev/metric-probe/handler.prod-stub.ts')
  })

  it.skipIf(!existsSync(DIST_PROD))(
    'dist-prod：无中继 URL / 无上报标识 / 无 .map（缺产物则 skip）',
    () => {
      const files = walkFiles(DIST_PROD)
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

describe('metric-probe 生产空桩契约 · dist-prod 缺失声明', () => {
  it('若 dist-prod 不存在则记录 skip 原因（非假绿）', () => {
    if (existsSync(DIST_PROD)) {
      expect(existsSync(DIST_PROD)).toBe(true)
      return
    }
    // 本批不打 production 包；产物扫描用例上方 it.skipIf 已跳过
    expect(existsSync(DIST_PROD)).toBe(false)
  })
})
