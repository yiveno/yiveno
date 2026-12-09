import { describe, expect, it } from 'vitest'

import {
  applyPreferenceImportSuppressions,
  buildPreferenceImportStatementTexts,
  detectPreferenceImportTemplate,
  mapPreferenceAiProposalToPreview,
  parsePreferenceImportPaste
} from '@/core/preferences/parse-preference-import'
import { buildPreferenceExportInstruction } from '@/core/preferences/preference-export-instruction'
import { sanitizePreferenceChipValue } from '@/core/preferences/user-preference'

describe('parsePreferenceImportPaste', () => {
  it('中文模板键名命中 → 本机确定性；敏感与推断默认不勾；标题前杂讯进未识别', () => {
    const raw = `前言杂讯

关注主题：
- 向量检索
- 图像生成（推断）

敏感信息：
- 家庭住址某某路

常看信息源：
- 无
`
    expect(detectPreferenceImportTemplate(raw)).toBe(true)
    const parsed = parsePreferenceImportPaste(raw)
    expect(parsed.kind).toBe('template')
    if (parsed.kind !== 'template') {
      return
    }
    const byText = Object.fromEntries(parsed.candidates.map(c => [c.text, c]))
    expect(byText['向量检索']?.selected).toBe(true)
    expect(byText['图像生成']?.selected).toBe(false)
    expect(byText['图像生成']?.inferred).toBe(true)
    expect(byText['家庭住址某某路']?.selected).toBe(false)
    expect(byText['家庭住址某某路']?.sensitive).toBe(true)
    expect(parsed.unrecognized.some(u => u.includes('前言杂讯'))).toBe(true)
    // 默认拼回原文不含敏感段与推断行
    const joined = parsed.statementTexts.join('\n')
    expect(joined).toContain('向量检索')
    expect(joined).not.toContain('家庭住址某某路')
    expect(joined).not.toContain('图像生成')
  })

  it('显式勾选敏感芯片后拼回原文才含敏感行', () => {
    const parsed = parsePreferenceImportPaste(`关注主题：
- 向量检索

敏感信息：
- 家庭住址某某路
`)
    expect(parsed.kind).toBe('template')
    if (parsed.kind !== 'template') {
      return
    }
    expect(parsed.statementTexts.join('\n')).not.toContain('家庭住址某某路')
    const withSensitiveChecked = parsed.candidates.map(c =>
      c.sensitive ? { ...c, selected: true } : c
    )
    const rebuilt = buildPreferenceImportStatementTexts(withSensitiveChecked)
    expect(rebuilt.join('\n')).toContain('家庭住址某某路')
  })

  it('已抑制芯片预览标 suppressed 且默认不勾', () => {
    const parsed = parsePreferenceImportPaste(`关注主题：
- rag
- llm
`)
    expect(parsed.kind).toBe('template')
    if (parsed.kind !== 'template') {
      return
    }
    const annotated = applyPreferenceImportSuppressions(parsed.candidates, new Set(['rag']))
    expect(annotated.find(c => c.text === 'rag')).toMatchObject({
      suppressed: true,
      selected: false
    })
    expect(annotated.find(c => c.text === 'llm')?.selected).toBe(true)
  })

  it('英文模板键名命中 → Topics/Sensitive 规则同构', () => {
    const raw = `Topics I follow:
- retrieval

Sensitive:
- passport number

Other preferences:
- dark mode (inferred)
`
    const parsed = parsePreferenceImportPaste(raw)
    expect(parsed.kind).toBe('template')
    if (parsed.kind !== 'template') {
      return
    }
    expect(parsed.candidates.find(c => c.text === 'retrieval')?.selected).toBe(true)
    expect(parsed.candidates.find(c => c.text === 'passport number')?.selected).toBe(false)
    expect(parsed.candidates.find(c => c.text === 'dark mode')?.selected).toBe(false)
  })

  it('未命中模板 → free_text', () => {
    const parsed = parsePreferenceImportPaste('just some chatty dump without headings')
    expect(parsed).toEqual({
      kind: 'free_text',
      rawText: 'just some chatty dump without headings'
    })
  })

  it('标题下无列表标记的行仍作候选（真实 AI 输出）', () => {
    const raw = `关注主题：
向量检索
图像生成（推断）

敏感信息：
家庭住址某某路
`
    const parsed = parsePreferenceImportPaste(raw)
    expect(parsed.kind).toBe('template')
    if (parsed.kind !== 'template') {
      return
    }
    const byText = Object.fromEntries(parsed.candidates.map(c => [c.text, c]))
    expect(byText['向量检索']?.selected).toBe(true)
    expect(byText['图像生成']?.selected).toBe(false)
    expect(byText['家庭住址某某路']?.selected).toBe(false)
    expect(byText['家庭住址某某路']?.sensitive).toBe(true)
  })

  it('导出指令含闭集键名', () => {
    expect(buildPreferenceExportInstruction('zh_CN')).toContain('关注主题')
    expect(buildPreferenceExportInstruction('en')).toContain('Topics I follow')
  })

  it('芯片 value 剥控制字符并限 80', () => {
    expect(sanitizePreferenceChipValue('  hello\u0000world  ')).toBe('helloworld')
    expect(sanitizePreferenceChipValue('x'.repeat(100))?.length).toBe(80)
    expect(sanitizePreferenceChipValue('   ')).toBeNull()
  })

  it('AI 提案映射：敏感/推断默认不勾', () => {
    const preview = mapPreferenceAiProposalToPreview({
      statements: ['整段'],
      chips: [
        { text: 'ok', inferred: false },
        { text: 'secret', sensitive: true },
        { text: 'guess', inferred: true }
      ],
      unrecognized: ['leftover']
    })
    expect(preview.candidates.find(c => c.text === 'ok')?.selected).toBe(true)
    expect(preview.candidates.find(c => c.text === 'secret')?.selected).toBe(false)
    expect(preview.candidates.find(c => c.text === 'guess')?.selected).toBe(false)
    expect(preview.unrecognized).toEqual(['leftover'])
    // AI 路 statementTexts 同走 gated：默认不含敏感/推断
    const joined = preview.statementTexts.join('\n')
    expect(joined).toContain('ok')
    expect(joined).not.toContain('secret')
    expect(joined).not.toContain('guess')
    expect(preview.statementsKeepDefault).toBe(true)
  })

  it('AI 路仅 statements 无候选：保留原文预览但默认不 keep', () => {
    const preview = mapPreferenceAiProposalToPreview({
      statements: ['Sensitive\n- passport number', 'I like retrieval'],
      chips: [],
      unrecognized: []
    })
    expect(preview.candidates).toHaveLength(0)
    expect(preview.statementTexts).toEqual(['Sensitive\n- passport number', 'I like retrieval'])
    expect(preview.statementsKeepDefault).toBe(false)
  })

  it('AI 路含敏感段：默认拼回后亲写段不含敏感行', () => {
    const preview = mapPreferenceAiProposalToPreview({
      statements: ['should not dump raw'],
      chips: [
        { text: 'retrieval', sectionKey: 'Topics I follow' },
        { text: 'passport number', sensitive: true, sectionKey: 'Sensitive' }
      ]
    })
    const rebuilt = buildPreferenceImportStatementTexts(preview.candidates)
    expect(rebuilt.join('\n')).toContain('retrieval')
    expect(rebuilt.join('\n')).not.toContain('passport number')
    expect(preview.statementTexts.join('\n')).not.toContain('passport number')
  })
})
