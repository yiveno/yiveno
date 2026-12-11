/**
 * 亲写否定句：闭集中英前缀、抽出证据、矛盾检测。
 */
import { describe, expect, it } from 'vitest'

import {
  PORTRAIT_EN_DENIAL_PREFIXES,
  PORTRAIT_ZH_DENIAL_PREFIXES,
  PORTRAIT_ZH_DENIAL_WRAPS,
  collectContestedUpdatesFromPreferenceDenials,
  extractPortraitDenialEvidence,
  parsePreferenceDenialPhrase,
  preferenceTextDeniesTheme
} from '@/core/portrait/portrait-user-write-contradiction'
import {
  PORTRAIT_APPROVE_SCORE,
  buildPortraitFactId,
  type PortraitFactRecord
} from '@/core/portrait/portrait-facts'

const OWNER = '11111111-1111-4111-8111-111111111111'
const NOW = '2026-12-11T12:00:00.000Z'

function fact(value: string): PortraitFactRecord {
  return {
    id: buildPortraitFactId(OWNER, 'contentTerm', value),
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

describe('portrait denial lexicon（闭集齐全）', () => {
  it('英文前缀闭集含 like/care/want/hate/dislike/avoid/interest', () => {
    const joined = PORTRAIT_EN_DENIAL_PREFIXES.join('|').toLowerCase()
    expect(joined).toContain("don't like")
    expect(joined).toContain('do not like')
    expect(joined).toContain("don't care about")
    expect(joined).toContain("don't want")
    expect(joined).toContain('hate ')
    expect(joined).toContain('dislike ')
    expect(joined).toContain('avoid ')
    expect(joined).toContain('not interested in')
    expect(PORTRAIT_EN_DENIAL_PREFIXES.length).toBeGreaterThanOrEqual(10)
  })

  it('中文前缀闭集含不喜欢/不关注/不要/避免等', () => {
    expect(PORTRAIT_ZH_DENIAL_PREFIXES).toEqual(
      expect.arrayContaining(['不喜欢', '不关注', '不要', '避免', '讨厌', '不想看', '别看'])
    )
    expect(PORTRAIT_ZH_DENIAL_WRAPS.some(w => w.suffix === '不感兴趣')).toBe(true)
  })
})

describe('parsePreferenceDenialPhrase', () => {
  it('识别中英否定前缀 + 主题', () => {
    expect(parsePreferenceDenialPhrase('不关注 React')?.themeSurface).toBe('react')
    expect(parsePreferenceDenialPhrase('不喜欢 TypeScript')?.themeSurface).toBe('typescript')
    expect(parsePreferenceDenialPhrase('不要 Vue')?.themeSurface).toBe('vue')
    expect(parsePreferenceDenialPhrase('避免 overtime')?.themeSurface).toBe('overtime')
    expect(parsePreferenceDenialPhrase("don't like React")?.themeSurface).toBe('react')
    expect(parsePreferenceDenialPhrase('avoid Kubernetes')?.themeSurface).toBe('kubernetes')
    expect(parsePreferenceDenialPhrase('对前端不感兴趣')?.themeSurface).toBe('前端')
  })

  it('正向句不解析为否定', () => {
    expect(parsePreferenceDenialPhrase('喜欢 React')).toBeNull()
    expect(parsePreferenceDenialPhrase('I like TypeScript')).toBeNull()
  })
})

describe('extractPortraitDenialEvidence / preferenceTextDeniesTheme', () => {
  it('从亲写抽出否定证据；同主题判定否认', () => {
    const text = '我喜欢 TypeScript\n不关注 React\nI avoid overtime work'
    const denials = extractPortraitDenialEvidence(text)
    const themes = denials.map(d => d.themeSurface)
    expect(themes).toEqual(expect.arrayContaining(['react', 'overtime work']))
    expect(themes.some(t => t.includes('typescript'))).toBe(false)
    expect(preferenceTextDeniesTheme(text, 'React')).toBe(true)
    expect(preferenceTextDeniesTheme(text, 'TypeScript')).toBe(false)
    expect(preferenceTextDeniesTheme("I don't like React anymore", 'React')).toBe(true)
  })

  it('无已有条目时仅留证据不要求建芯片（抽空列表可空）', () => {
    expect(extractPortraitDenialEvidence('')).toEqual([])
    expect(extractPortraitDenialEvidence('只写正向 likes cats')).toEqual([])
  })
})

describe('collectContestedUpdatesFromPreferenceDenials', () => {
  it('已有同主题 → contested；无关主题不动', () => {
    const updates = collectContestedUpdatesFromPreferenceDenials({
      existing: [fact('React'), fact('TypeScript')],
      ownerId: OWNER,
      preferenceText: '不关注 React',
      nowIso: NOW
    })
    expect(updates).toHaveLength(1)
    expect(updates[0]?.value).toBe('React')
    expect(updates[0]?.state).toBe('contested')
  })
})
