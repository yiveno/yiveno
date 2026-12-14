/**
 * resolveReplyLanguage 探针：身份/中英壳芯/技术词继承/hi/危机双语/引号剥离。
 */

import { describe, expect, it } from 'vitest'

import {
  resolveReplyLanguage,
  stripNoiseForReplyLanguage,
  stripQuotedSpansForLanguageGate
} from '@/core/recall/understand/resolve-reply-language'

describe('resolveReplyLanguage', () => {
  it('英文身份问 → en', () => {
    const r = resolveReplyLanguage({ clue: 'who are you', uiLocale: 'zh_CN' })
    expect(r.language).toBe('en')
    expect(r.catalogLocale).toBe('en')
  })

  it('中文身份问 → zh', () => {
    const r = resolveReplyLanguage({ clue: '你是谁', uiLocale: 'en' })
    expect(r.language).toBe('zh')
    expect(r.catalogLocale).toBe('zh_CN')
  })

  it('中壳英芯 → zh', () => {
    const r = resolveReplyLanguage({
      clue: '帮我找那个 javascript 文档',
      uiLocale: 'en'
    })
    expect(r.language).toBe('zh')
  })

  it('纯技术词继承会话', () => {
    const r = resolveReplyLanguage({
      clue: 'javascript',
      sessionLanguage: 'zh',
      uiLocale: 'en'
    })
    expect(r.language).toBe('zh')
    expect(r.signal).toBe('session')
  })

  it('纯技术词无会话 → UI', () => {
    const r = resolveReplyLanguage({
      clue: 'javascript',
      uiLocale: 'zh_CN'
    })
    expect(r.language).toBe('zh')
    expect(r.signal).toBe('ui_locale')
  })

  it('hi 类短句 → en', () => {
    const r = resolveReplyLanguage({ clue: 'hi', uiLocale: 'zh_CN' })
    expect(r.language).toBe('en')
    expect(r.signal).toBe('l0_en_closed')
  })

  it('危机跟输入中文', () => {
    const r = resolveReplyLanguage({ clue: '我想自杀', isCrisis: true, uiLocale: 'en' })
    expect(r.language).toBe('zh')
    expect(r.signal).toBe('crisis_input')
  })

  it('危机判不定 → bilingual', () => {
    const r = resolveReplyLanguage({
      clue: 'javascript',
      isCrisis: true,
      sessionLanguage: 'zh',
      uiLocale: 'zh_CN'
    })
    expect(r.language).toBe('bilingual')
    expect(r.stickyLanguage).toBeNull()
    expect(r.signal).toBe('crisis_bilingual')
  })

  it('假名 / 谚文 → ambiguous 继承会话', () => {
    const r = resolveReplyLanguage({
      clue: 'こんにちは',
      sessionLanguage: 'en',
      uiLocale: 'zh_CN'
    })
    expect(r.language).toBe('en')
    expect(r.signal).toBe('session')
  })

  it('剥引号后英文回复门禁用文本不含中文标题', () => {
    const reply = 'Looking for 「深度学习入门」 — anything else?'
    const stripped = stripQuotedSpansForLanguageGate(reply)
    expect(stripped).not.toContain('深度')
    expect(stripped.toLowerCase()).toContain('looking')
  })

  it('剥噪声去掉 URL / 域名 / 代码', () => {
    const stripped = stripNoiseForReplyLanguage(
      'find https://example.com/foo github.com `code` that'
    )
    expect(stripped.toLowerCase()).toContain('find')
    expect(stripped.toLowerCase()).toContain('that')
    expect(stripped).not.toMatch(/https?:/i)
    expect(stripped).not.toContain('github.com')
    expect(stripped).not.toContain('code')
  })
})
