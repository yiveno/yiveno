import { describe, expect, it } from 'vitest'

import { mapPreferenceAiProposalToPreview } from '@/core/preferences/parse-preference-import'
import { resolvePreferenceImportStatementText } from '@/core/preferences/resolve-preference-import-statement-text'

describe('resolvePreferenceImportStatementText', () => {
  it('有候选：按勾选 gated 拼回（敏感未勾不进）', () => {
    const preview = mapPreferenceAiProposalToPreview({
      statements: ['ignored when chips exist'],
      chips: [
        { text: 'retrieval', sectionKey: 'Topics I follow' },
        { text: 'passport number', sensitive: true, sectionKey: 'Sensitive' }
      ]
    })
    const text = resolvePreferenceImportStatementText({
      candidates: preview.candidates,
      previewStatements: preview.statementTexts,
      statementsKeep: true
    })
    expect(text).toContain('retrieval')
    expect(text).not.toContain('passport number')
  })

  it('AI 无芯片含敏感段：statementsKeepDefault=false → 默认正文为空', () => {
    const preview = mapPreferenceAiProposalToPreview({
      statements: ['Sensitive\n- passport number', 'I like retrieval'],
      chips: []
    })
    expect(preview.statementsKeepDefault).toBe(false)
    const text = resolvePreferenceImportStatementText({
      candidates: preview.candidates,
      previewStatements: preview.statementTexts,
      statementsKeep: preview.statementsKeepDefault
    })
    expect(text).toBe('')
  })

  it('无候选且 keep=true：拼回 previewStatements', () => {
    const text = resolvePreferenceImportStatementText({
      candidates: [],
      previewStatements: ['Topics I follow\n- rag', 'Other preferences\n- dark mode'],
      statementsKeep: true
    })
    expect(text).toContain('rag')
    expect(text).toContain('dark mode')
  })
})
