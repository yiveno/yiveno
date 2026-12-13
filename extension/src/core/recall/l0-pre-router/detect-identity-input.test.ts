/**
 * L0 身份闭集：自我介绍整句命中；混合检索句放行。
 */
import { describe, expect, it } from 'vitest'

import { detectIdentityInput } from '@/core/recall/l0-pre-router/detect-identity-input'

describe('detectIdentityInput · 自我介绍闭集', () => {
  it.each([
    '介绍下自己',
    '介绍一下自己',
    '自我介绍一下',
    '介绍一下你自己',
    '介绍下你自己',
    '请介绍一下自己',
    'introduce yourself',
    'please introduce yourself',
    'tell me about yourself',
    '介绍下自己！',
    'Introduce yourself?'
  ])('整句命中：%s', clue => {
    expect(detectIdentityInput(clue)).toBe(true)
  })

  it.each([
    '找介绍下自己那篇文章',
    '介绍下自己那篇文章',
    'find the article about introduce yourself',
    'tell me about yourself that I saved',
    '你是谁顺便找我昨天存的 AI 文章'
  ])('混合检索句不触发：%s', clue => {
    expect(detectIdentityInput(clue)).toBe(false)
  })
})
