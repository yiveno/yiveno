/**
 * 生产剔除证据：页/offscreen/content 仅 DEV 动态 import；
 * SW 经 metric-probe/runtime 静态安装，生产由 vite alias → runtime.prod-stub。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { PROD_DEV_STUBS } from '../../../../vite/prod-dev-stubs.manifest'

describe('error-fingerprint · 生产剔除契约', () => {
  it('bootstrap 仅 DEV 动态 import install-error-fingerprint-probe', () => {
    const boot = readFileSync(
      resolve(import.meta.dirname, '../../../pages/shared/bootstrap-extension-ui.ts'),
      'utf8'
    )
    expect(boot).toContain('import.meta.env.DEV')
    expect(boot).toMatch(
      /import\('@\/infrastructure\/debug\/error-fingerprint\/install-error-fingerprint-probe'\)/
    )
    expect(boot).not.toMatch(
      /^import\s+.*from\s+['"]@\/infrastructure\/debug\/error-fingerprint\/install-error-fingerprint-probe['"]/m
    )
  })

  it('install 入口再守卫 import.meta.env.DEV', () => {
    const install = readFileSync(
      resolve(import.meta.dirname, 'install-error-fingerprint-probe.ts'),
      'utf8'
    )
    expect(install).toMatch(/if\s*\(\s*!import\.meta\.env\.DEV\s*\)\s*\{[\s\S]*?return/)
  })

  it('prod-dev-stubs 清单含 runtime 空桩（含本探针静态边）', () => {
    expect(
      PROD_DEV_STUBS.some(
        s => s.stubRel === 'infrastructure/debug/metric-probe/runtime.prod-stub.ts'
      )
    ).toBe(true)
  })

  it('emit-sample 不静态 import ingest（防 content 拖入聚合器）', () => {
    const emit = readFileSync(resolve(import.meta.dirname, 'emit-sample.ts'), 'utf8')
    expect(emit).not.toMatch(/from\s+['"]@\/infrastructure\/debug\/metric-probe\/ingest['"]/)
    expect(emit).not.toMatch(/from\s+['"]@\/dev\/metric-probe\/ingest['"]/)
    expect(emit).toContain('DEV_PROBE_SAMPLE')
  })
})
