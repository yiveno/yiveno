/**
 * 批 B：写入裁决管线 — 重复主题归并、亲写矛盾、质量门槛、墓碑、归并失败降级。
 */
import { describe, expect, it } from 'vitest'

import {
  adjudicatePortraitEvidence,
  adjudicatePortraitEvidenceBatch,
  type PortraitEvidenceCandidate
} from '@/core/portrait/adjudicate-portrait-evidence'
import {
  PORTRAIT_APPROVE_SCORE,
  PORTRAIT_BEHAVIOR_INITIAL,
  PORTRAIT_INFERENCE_INITIAL,
  buildPortraitFactId,
  type PortraitFactRecord
} from '@/core/portrait/portrait-facts'
import type { PortraitTombstoneRecord } from '@/core/portrait/portrait-tombstone'

const OWNER = '11111111-1111-4111-8111-111111111111'
const NOW = '2026-12-11T12:00:00.000Z'

function inferenceCandidate(value: string, ref = 'note:1'): PortraitEvidenceCandidate {
  return {
    ownerId: OWNER,
    slot: 'contentTerm',
    value,
    source: {
      type: 'inference',
      ref,
      score: PORTRAIT_INFERENCE_INITIAL,
      observedAt: NOW
    },
    initialCredibility: PORTRAIT_INFERENCE_INITIAL,
    channel: 'inference'
  }
}

function domainCandidate(value: string): PortraitEvidenceCandidate {
  return {
    ownerId: OWNER,
    slot: 'contentTerm',
    value,
    source: {
      type: 'inference',
      ref: 'note:domain',
      score: PORTRAIT_INFERENCE_INITIAL,
      observedAt: NOW
    },
    initialCredibility: PORTRAIT_INFERENCE_INITIAL,
    channel: 'domain'
  }
}

function userFact(value: string): PortraitFactRecord {
  const id = buildPortraitFactId(OWNER, 'contentTerm', value)
  return {
    id,
    ownerId: OWNER,
    slot: 'contentTerm',
    value,
    credibility: PORTRAIT_APPROVE_SCORE,
    state: 'verified',
    sources: [
      { type: 'manual', ref: 'preference:1', score: PORTRAIT_APPROVE_SCORE, observedAt: NOW }
    ],
    inPortrait: true,
    createdAt: NOW,
    updatedAt: NOW,
    validFrom: NOW,
    validTo: null,
    learnedAt: NOW,
    lastDecayAt: null
  }
}

describe('adjudicatePortraitEvidence · 衰减后新证据恢复', () => {
  it('衰减封顶分后归并按源分数恢复已佐证并清 lastDecayAt', async () => {
    const id = buildPortraitFactId(OWNER, 'contentTerm', 'react')
    const demoted: PortraitFactRecord = {
      id,
      ownerId: OWNER,
      slot: 'contentTerm',
      value: 'React',
      credibility: 0.59,
      state: 'unconfirmed',
      sources: [
        { type: 'inference', ref: 'old', score: 0.7, observedAt: '2026-06-01T00:00:00.000Z' }
      ],
      inPortrait: false,
      createdAt: NOW,
      updatedAt: NOW,
      validFrom: NOW,
      validTo: null,
      learnedAt: NOW,
      lastDecayAt: NOW
    }
    const decision = await adjudicatePortraitEvidence({
      candidate: {
        ownerId: OWNER,
        slot: 'contentTerm',
        value: 'React',
        source: {
          type: 'inference',
          ref: 'fresh',
          score: PORTRAIT_INFERENCE_INITIAL,
          observedAt: NOW
        },
        initialCredibility: PORTRAIT_INFERENCE_INITIAL,
        channel: 'inference'
      },
      existing: [demoted],
      tombstones: [],
      preferenceText: '',
      nowIso: NOW
    })
    expect(decision.action).toBe('upsert')
    if (decision.action !== 'upsert') {
      return
    }
    expect(decision.created).toBe(false)
    expect(decision.record.lastDecayAt).toBeNull()
    expect(decision.record.credibility).toBe(0.7)
    expect(decision.record.state).toBe('corroborated')
  })
})

function tombstone(value: string): PortraitTombstoneRecord {
  return {
    id: buildPortraitFactId(OWNER, 'contentTerm', value),
    ownerId: OWNER,
    slot: 'contentTerm',
    value: value.toLowerCase(),
    preferenceTextVersion: 't1',
    themeInTextAtDelete: true,
    clearedFromText: false,
    deletedAt: NOW
  }
}

describe('adjudicatePortraitEvidence', () => {
  it('重复主题不新建：同义/精确归并合并来源', async () => {
    const existing = [userFact('React')]
    const decision = await adjudicatePortraitEvidence({
      candidate: inferenceCandidate('react.js'),
      existing,
      tombstones: [],
      preferenceText: 'I like React',
      nowIso: NOW
    })
    expect(decision.action).toBe('upsert')
    if (decision.action !== 'upsert') {
      return
    }
    expect(decision.created).toBe(false)
    expect(decision.mergeKind).toBe('synonym')
    expect(decision.record.id).toBe(existing[0]!.id)
    expect(decision.record.sources.some(s => s.type === 'inference')).toBe(true)
    expect(decision.record.sources.some(s => s.type === 'manual')).toBe(true)
    expect(decision.record.state).toBe('verified')
  })

  it('亲写否定矛盾 → contested，不生成对立条目', async () => {
    const existing = [userFact('React')]
    const decision = await adjudicatePortraitEvidence({
      candidate: inferenceCandidate('React'),
      existing,
      tombstones: [],
      preferenceText: "I don't like React anymore",
      nowIso: NOW
    })
    expect(decision.action).toBe('skip')
    if (decision.action !== 'skip') {
      return
    }
    expect(decision.reason).toBe('user_write_contradiction')
    expect(decision.contestedUpdates?.length).toBe(1)
    expect(decision.contestedUpdates?.[0]?.state).toBe('contested')
  })

  it('亲写否定句候选不得建正向芯片；已有同主题 → contested', async () => {
    const existing = [userFact('React')]
    const decision = await adjudicatePortraitEvidence({
      candidate: {
        ownerId: OWNER,
        slot: 'contentTerm',
        value: '不关注 React',
        source: {
          type: 'manual',
          ref: 'preference:1',
          score: PORTRAIT_APPROVE_SCORE,
          observedAt: NOW
        },
        initialCredibility: PORTRAIT_APPROVE_SCORE,
        channel: 'preference_chip'
      },
      existing,
      tombstones: [],
      preferenceText: '不关注 React',
      nowIso: NOW
    })
    expect(decision.action).toBe('skip')
    if (decision.action !== 'skip') {
      return
    }
    expect(decision.reason).toBe('user_write_contradiction')
    expect(decision.log.steps).toContain('user_write_denial_phrase')
    expect(decision.contestedUpdates?.length).toBe(1)
    expect(decision.contestedUpdates?.[0]?.state).toBe('contested')
  })

  it('否定句且无已有条目 → skip、无 contested、不新建', async () => {
    const decision = await adjudicatePortraitEvidence({
      candidate: {
        ownerId: OWNER,
        slot: 'contentTerm',
        value: '避免 overtime',
        source: {
          type: 'manual',
          ref: 'preference:1',
          score: PORTRAIT_APPROVE_SCORE,
          observedAt: NOW
        },
        initialCredibility: PORTRAIT_APPROVE_SCORE,
        channel: 'preference_chip'
      },
      existing: [],
      tombstones: [],
      preferenceText: '避免 overtime',
      nowIso: NOW
    })
    expect(decision.action).toBe('skip')
    if (decision.action !== 'skip') {
      return
    }
    expect(decision.reason).toBe('user_write_contradiction')
    expect(decision.contestedUpdates ?? []).toHaveLength(0)
  })

  it('中文亲写否定：推断同主题不生成对立正向', async () => {
    const decision = await adjudicatePortraitEvidence({
      candidate: inferenceCandidate('React'),
      existing: [],
      tombstones: [],
      preferenceText: '平时不关注 React',
      nowIso: NOW
    })
    expect(decision.action).toBe('skip')
    if (decision.action !== 'skip') {
      return
    }
    expect(decision.reason).toBe('user_write_contradiction')
    expect(decision.log.steps).toContain('user_write_denial')
  })

  it('域名通道通用词被质量门槛拦截', async () => {
    const decision = await adjudicatePortraitEvidence({
      candidate: domainCandidate('ai'),
      existing: [],
      tombstones: [],
      preferenceText: '',
      nowIso: NOW
    })
    expect(decision.action).toBe('skip')
    if (decision.action !== 'skip') {
      return
    }
    expect(decision.reason).toBe('quality')
  })

  it('墓碑拦截：未复活主题跳过', async () => {
    const decision = await adjudicatePortraitEvidence({
      candidate: inferenceCandidate('TypeScript'),
      existing: [],
      tombstones: [tombstone('TypeScript')],
      preferenceText: '关注主题：\n- Rust',
      nowIso: NOW
    })
    expect(decision.action).toBe('skip')
    if (decision.action !== 'skip') {
      return
    }
    expect(decision.reason).toBe('tombstone')
  })

  it('语义归并失败/不可用 → 降级新建', async () => {
    const nearby: PortraitFactRecord = {
      id: buildPortraitFactId(OWNER, 'contentTerm', 'typescriptlang'),
      ownerId: OWNER,
      slot: 'contentTerm',
      value: 'typescriptlang',
      credibility: PORTRAIT_BEHAVIOR_INITIAL,
      state: 'verified',
      sources: [
        {
          type: 'behavior',
          ref: 'behavior:typescriptlang.org',
          score: PORTRAIT_BEHAVIOR_INITIAL,
          observedAt: NOW
        }
      ],
      inPortrait: true,
      createdAt: NOW,
      updatedAt: NOW,
      validFrom: NOW,
      validTo: null,
      learnedAt: NOW,
      lastDecayAt: null
    }
    // typescript ↔ typescriptlang：相近（包含）但确定性不同键
    const decision = await adjudicatePortraitEvidence({
      candidate: inferenceCandidate('typescript'),
      existing: [nearby],
      tombstones: [],
      preferenceText: '',
      nowIso: NOW,
      semanticMerge: async () => ({ kind: 'unavailable', reason: 'quota' })
    })
    expect(decision.action).toBe('upsert')
    if (decision.action !== 'upsert') {
      return
    }
    expect(decision.created).toBe(true)
    expect(decision.mergeKind).toBe('none')
    expect(decision.log.semanticMerge).toBe('unavailable')
    expect(decision.record.value.toLowerCase()).toBe('typescript')
  })

  it('批量：墓碑路径与归并路径并存', async () => {
    const batch = await adjudicatePortraitEvidenceBatch({
      candidates: [
        inferenceCandidate('TypeScript', 'note:a'),
        inferenceCandidate('vector', 'note:b'),
        inferenceCandidate('vector', 'note:c')
      ],
      existing: [],
      tombstones: [tombstone('TypeScript')],
      preferenceText: '',
      nowIso: NOW
    })
    expect(batch.skipped.some(s => s.reason === 'tombstone')).toBe(true)
    expect(batch.created).toBe(1)
    expect(batch.merged).toBe(1)
    const vector = batch.upserts.find(r => r.value === 'vector')
    expect(vector).toBeTruthy()
    expect(vector!.sources).toHaveLength(2)
  })
})
