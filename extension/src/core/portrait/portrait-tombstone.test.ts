/**
 * 墓碑抑制与亲写文本复活规则。
 */
import { describe, expect, it } from 'vitest'

import {
  hashPreferenceTextVersion,
  isPortraitThemeSuppressedByTombstone,
  preferenceTextContainsTheme,
  type PortraitTombstoneRecord
} from '@/core/portrait/portrait-tombstone'

const OWNER = '11111111-1111-4111-8111-111111111111'
const NOW = '2026-12-11T00:00:00.000Z'

function tomb(
  partial: Partial<PortraitTombstoneRecord> & Pick<PortraitTombstoneRecord, 'value'>
): PortraitTombstoneRecord {
  const value = partial.value
  return {
    id: `${OWNER}\0contentTerm\0${value}`,
    ownerId: OWNER,
    slot: 'contentTerm',
    preferenceTextVersion: 't1',
    themeInTextAtDelete: true,
    clearedFromText: false,
    deletedAt: NOW,
    ...partial,
    value
  }
}

describe('portrait-tombstone', () => {
  it('hashPreferenceTextVersion 对同文稳定、异文不同', () => {
    expect(hashPreferenceTextVersion('hello')).toBe(hashPreferenceTextVersion(' hello '))
    expect(hashPreferenceTextVersion('a')).not.toBe(hashPreferenceTextVersion('b'))
  })

  it('删除时已在文本中的主题：同文保存仍抑制', () => {
    const text = '关注主题：\n- TypeScript'
    expect(preferenceTextContainsTheme(text, 'typescript')).toBe(true)
    const gate = isPortraitThemeSuppressedByTombstone(
      tomb({ value: 'typescript', themeInTextAtDelete: true }),
      text
    )
    expect(gate.suppressed).toBe(true)
  })

  it('删除时已在文本：先缺席再出现才复活', () => {
    const t = tomb({ value: 'typescript', themeInTextAtDelete: true, clearedFromText: false })
    const absent = isPortraitThemeSuppressedByTombstone(t, '关注主题：\n- Rust')
    expect(absent.suppressed).toBe(true)
    expect(absent.nextTombstone?.clearedFromText).toBe(true)
    const again = isPortraitThemeSuppressedByTombstone(
      absent.nextTombstone!,
      '关注主题：\n- TypeScript'
    )
    expect(again.suppressed).toBe(false)
  })

  it('删除时不在文本：亲写新增该主题可复活', () => {
    const gate = isPortraitThemeSuppressedByTombstone(
      tomb({ value: 'embeddings', themeInTextAtDelete: false }),
      '关注主题：\n- embeddings'
    )
    expect(gate.suppressed).toBe(false)
  })
})
