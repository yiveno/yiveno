/**
 * 生产剔除证据：页/offscreen/content 仅 DEV 动态 import；
 * SW 经 metric-probe/runtime 静态安装，生产由 vite alias → runtime.prod-stub。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

describe('error-fingerprint · 生产剔除契约', () => {
  it('bootstrap 仅 DEV 动态 import install-error-fingerprint-probe', () => {
    const boot = readFileSync(
      resolve(import.meta.dirname, '../../pages/shared/bootstrap-extension-ui.ts'),
      'utf8'
    )
    expect(boot).toContain('import.meta.env.DEV')
    expect(boot).toMatch(/import\('@\/dev\/error-fingerprint\/install-error-fingerprint-probe'\)/)
    expect(boot).not.toMatch(
      /^import\s+.*from\s+['"]@\/dev\/error-fingerprint\/install-error-fingerprint-probe['"]/m
    )
  })

  it('install 入口再守卫 import.meta.env.DEV', () => {
    const install = readFileSync(
      resolve(import.meta.dirname, 'install-error-fingerprint-probe.ts'),
      'utf8'
    )
    expect(install).toMatch(/if\s*\(\s*!import\.meta\.env\.DEV\s*\)\s*\{[\s\S]*?return/)
  })

  it('vite.config 生产 alias 仍指向 runtime prod-stub（含本探针静态边）', () => {
    const vite = readFileSync(resolve(import.meta.dirname, '../../../vite.config.ts'), 'utf8')
    expect(vite).toContain('dev/metric-probe/runtime.prod-stub.ts')
  })

  it('emit-sample 不静态 import ingest（防 content 拖入聚合器）', () => {
    const emit = readFileSync(resolve(import.meta.dirname, 'emit-sample.ts'), 'utf8')
    expect(emit).not.toMatch(/from\s+['"]@\/dev\/metric-probe\/ingest['"]/)
    expect(emit).toContain('DEV_PROBE_SAMPLE')
  })
})
