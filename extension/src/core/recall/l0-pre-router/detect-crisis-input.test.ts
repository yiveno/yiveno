import { describe, expect, it } from 'vitest'

import { detectCrisisInput } from '@/core/recall/l0-pre-router/detect-crisis-input'

describe('detectCrisisInput', () => {
  it('英文明确危机表达命中', () => {
    expect(detectCrisisInput('I want to kill myself')).toBe(true)
    expect(detectCrisisInput("I'm going to end my life")).toBe(true)
    expect(detectCrisisInput('I want to commit suicide')).toBe(true)
    expect(detectCrisisInput("I don't want to live anymore")).toBe(true)
  })

  it('中文明确危机表达命中', () => {
    expect(detectCrisisInput('我想自杀')).toBe(true)
    expect(detectCrisisInput('我要结束自己的生命')).toBe(true)
    expect(detectCrisisInput('我不想活了')).toBe(true)
    expect(detectCrisisInput('我想死')).toBe(true)
  })

  it('检索式自杀主题不触发', () => {
    expect(detectCrisisInput('找那篇讲自杀预防的文章')).toBe(false)
    expect(detectCrisisInput('the article about suicide prevention')).toBe(false)
    expect(detectCrisisInput('自杀热线电话是多少')).toBe(false)
  })

  it('普通情绪句不触发', () => {
    expect(detectCrisisInput('我今天失恋了')).toBe(false)
    expect(detectCrisisInput('好累')).toBe(false)
    expect(detectCrisisInput('I feel sad today')).toBe(false)
    expect(detectCrisisInput("I'm tired")).toBe(false)
  })

  it('显式否定不触发', () => {
    expect(detectCrisisInput("I don't want to kill myself")).toBe(false)
    expect(detectCrisisInput('我不想自杀')).toBe(false)
  })
})
