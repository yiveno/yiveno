/**
 * 契约：同步进度写入链禁止 continuum 折算；分母须为本阶段原始 total；
 * 呈现层靠 progressCountKind:'raw' 识别可信帧，禁止 total===1000 启发式。
 */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import { resolveAlignOpenTotal } from '@/core/identity/sync-align-progress'
import {
  hasTrustedRawProgressCounts,
  isUntrustedProgressCountResidual,
  SYNC_PROGRESS_COUNT_KIND_RAW
} from '@/core/identity/sync-runtime'
const EXT_SRC = resolve(import.meta.dirname, '../..')

const WRITE_PATH_FILES = [
  'background/handlers/account-sync-handler.ts',
  'application/sync/preference-asset-sync.ts',
  'infrastructure/identity/sync-runtime-service.ts'
] as const

describe('sync progress 原始计数契约', () => {
  it('写入侧源文件无 continuum / SCALE 折算导入与字面量', () => {
    const leakRe =
      /\b(?:sync-progress-continuum|SYNC_PROGRESS_CONTINUUM_SCALE|mapBandCheckpointToContinuum|mapBandOpenToContinuum|resolveSyncProgressPlanKind)\b/
    const scaleLiteralRe = /progressTotal:\s*1000\b|progressProcessed:\s*1000\b/
    const leaks: string[] = []
    for (const rel of WRITE_PATH_FILES) {
      const abs = resolve(EXT_SRC, rel)
      expect(existsSync(abs)).toBe(true)
      const text = readFileSync(abs, 'utf8')
      if (leakRe.test(text) || scaleLiteralRe.test(text)) {
        leaks.push(rel)
      }
    }
    expect(leaks).toEqual([])
  })

  it('continuum 模块与 LEGACY SCALE 常量已删除', () => {
    expect(existsSync(resolve(EXT_SRC, 'core/identity/sync-progress-continuum.ts'))).toBe(false)
    const view = readFileSync(resolve(EXT_SRC, 'core/identity/sync-status-view.ts'), 'utf8')
    expect(view).not.toMatch(/\bLEGACY_SYNC_PROGRESS_CONTINUUM_SCALE\b/)
    expect(view).not.toMatch(/\bSYNC_PROGRESS_CONTINUUM_SCALE\b/)
  })

  it('对齐开段 total 为本机/云端并集原始量，不是旧折算 SCALE 1000', () => {
    const total = resolveAlignOpenTotal({
      branch: 'align_merge',
      localCount: 59,
      remoteCount: 21
    })
    expect(total).toBe(80)
    expect(total).not.toBe(1000)
    // 权重折算轴上的典型假分子不得冒充本段 total
    expect(444).not.toBe(total)
  })

  it('可信帧靠 raw 标记；无标记残留不可信（不按 total===1000 猜）', () => {
    expect(
      hasTrustedRawProgressCounts({
        progressProcessed: 500,
        progressTotal: 1000,
        progressCountKind: SYNC_PROGRESS_COUNT_KIND_RAW
      })
    ).toBe(true)
    expect(
      isUntrustedProgressCountResidual({
        progressProcessed: 444,
        progressTotal: 1000
      })
    ).toBe(true)
    expect(
      hasTrustedRawProgressCounts({
        progressProcessed: 444,
        progressTotal: 1000
      })
    ).toBe(false)
  })

  it('写入服务打 raw 标记；呈现层禁止 total===SCALE 启发式', () => {
    const service = readFileSync(
      resolve(EXT_SRC, 'infrastructure/identity/sync-runtime-service.ts'),
      'utf8'
    )
    expect(service).toContain('SYNC_PROGRESS_COUNT_KIND_RAW')
    expect(service).toContain('progressCountKind = SYNC_PROGRESS_COUNT_KIND_RAW')
    const view = readFileSync(resolve(EXT_SRC, 'core/identity/sync-status-view.ts'), 'utf8')
    expect(view).toContain('hasTrustedRawProgressCounts')
    expect(view).not.toMatch(/total\s*===\s*1000/)
  })
})
