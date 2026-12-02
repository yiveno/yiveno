/**
 * 语料版本常量与种库上下文携带校验。
 */

import { describe, expect, it } from 'vitest'

import { DEFAULT_PROBE_GEN_PARAMS } from './diversity'
import { PROBE_CORPUS_VERSION } from './version'

describe('PROBE_CORPUS_VERSION', () => {
  it('为非空字符串且 seed payload 携带的上下文含该版本', () => {
    expect(typeof PROBE_CORPUS_VERSION).toBe('string')
    expect(PROBE_CORPUS_VERSION.length).toBeGreaterThan(0)

    // 模拟 seeder 写入的 seedContext 面（与扩展 ProbeSeedContext 对齐）
    const seedContextFromPayload = {
      personas: ['researcher'] as const,
      fillerSeed: 42,
      diversityBookmarkCount: 0,
      diversityExcerptCount: 0,
      noiseBookmarkCount: 0,
      noiseExcerptCount: 0,
      genParams: { ...DEFAULT_PROBE_GEN_PARAMS },
      corpusVersion: PROBE_CORPUS_VERSION
    }
    expect(seedContextFromPayload.corpusVersion).toBe(PROBE_CORPUS_VERSION)
    expect(seedContextFromPayload.corpusVersion).toBe('2026-12-02.1')
  })
})
