import { describe, expect, it } from 'vitest'

import {
  detectPreferenceImportTemplate,
  mapPreferenceAiProposalToPreview,
  parsePreferenceImportPaste
} from '@/core/preferences/parse-preference-import'
import { buildPreferenceExportInstruction } from '@/core/preferences/preference-export-instruction'
import { sanitizePreferenceChipValue } from '@/core/preferences/user-preference'

describe('parsePreferenceImportPaste', () => {
  it('中文模板键名命中 → 本机确定性；敏感与推断默认不勾；未识别区可见', () => {
    const raw = `前言杂讯

关注主题：
- 向量检索
- 图像生成（推断）

敏感信息：
- 家庭住址某某路

常看信息源：
- 无

尾巴也丢这里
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
    expect(parsed.unrecognized.some(u => u.includes('尾巴也丢这里'))).toBe(true)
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
  })
})
