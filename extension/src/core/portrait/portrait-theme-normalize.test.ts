import { describe, expect, it } from 'vitest'

import {
  arePortraitThemesCloseForSemanticMerge,
  portraitThemeMergeKey,
  portraitThemesDeterministicallySame
} from '@/core/portrait/portrait-theme-normalize'

describe('portrait-theme-normalize', () => {
  it('大小写与空白折叠为同键', () => {
    expect(portraitThemesDeterministicallySame('  Type Script  ', 'type script')).toBe(true)
  })

  it('闭集同义表归并', () => {
    expect(portraitThemeMergeKey('React.js')).toBe('react')
    expect(portraitThemeMergeKey('reactjs')).toBe('react')
    expect(portraitThemesDeterministicallySame('node.js', 'NodeJS')).toBe(true)
  })

  it('相近判定：包含或编辑距离 ≤2', () => {
    expect(arePortraitThemesCloseForSemanticMerge('typescript', 'typescriptlang')).toBe(true)
    expect(arePortraitThemesCloseForSemanticMerge('vector', 'vectors')).toBe(true)
    expect(arePortraitThemesCloseForSemanticMerge('rag', 'embedding')).toBe(false)
  })
})
