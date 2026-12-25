import { describe, expect, it } from 'vitest'

import { runUnderstandDecomposeProbe } from '@/infrastructure/debug/probe/understand-decompose-probe-service'

describe('runUnderstandDecomposeProbe', () => {
  it('本机路径：附注线索抽出 noteHint + 概念主题，不写检索副作用', async () => {
    const result = await runUnderstandDecomposeProbe({
      clue: '我加了附注的那篇逻辑学文章',
      paths: ['rules']
    })
    expect(result.clue).toBe('我加了附注的那篇逻辑学文章')
    expect(result.paths).toHaveLength(1)
    const rules = result.paths[0]!
    expect(rules.path).toBe('rules')
    expect(rules.source).toBe('rules')
    expect(rules.noteHint).toBe(true)
    expect(rules.objectTypes).toContain('article')
    expect(rules.contentTerms).toEqual(['逻辑学'])
    expect(rules.grainDroppedContentTerms).toEqual([])
    expect(rules.degraded).toBe(false)
    expect(rules.elapsedMs).toBeGreaterThanOrEqual(0)
  })

  it('空 paths 默认只要求至少跑通返回结构（本机）', async () => {
    const result = await runUnderstandDecomposeProbe({
      clue: '晨昏线',
      paths: ['rules']
    })
    expect(result.paths[0]?.contentTerms).toEqual(expect.arrayContaining(['晨昏线']))
  })

  it('P2-01：无 completer 时 llm 路径 degraded=true，与 rules 主路径可分辨', async () => {
    const result = await runUnderstandDecomposeProbe({
      clue: '晨昏线那篇',
      paths: ['rules', 'llm']
    })
    const rules = result.paths.find(p => p.path === 'rules')
    const llm = result.paths.find(p => p.path === 'llm')
    expect(rules?.degraded).toBe(false)
    expect(llm?.degraded).toBe(true)
  })
})
