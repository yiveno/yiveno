/**
 * 划词浮层 critical keys ↔ en/zh_CN messages.json 契约：注册必有双语非空 message。
 */

import { describe, expect, it } from 'vitest'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'

import { SELECTION_TOOLBAR_CRITICAL_MESSAGE_KEYS } from '@/infrastructure/i18n/selection-toolbar-critical-keys'
import { findEmptyLocaleMessages } from '@/infrastructure/i18n/find-empty-locale-messages'

const extensionRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const enPath = join(extensionRoot, 'public/_locales/en/messages.json')
const zhPath = join(extensionRoot, 'public/_locales/zh_CN/messages.json')

type LocaleMessages = Record<string, { message?: unknown }>

function loadMessages(path: string): LocaleMessages {
  return JSON.parse(readFileSync(path, 'utf8')) as LocaleMessages
}

/** critical 相对双语 messages 的缺失表（键不存在）。 */
function findMissingCriticalLocaleKeys(input: {
  criticalKeys: readonly string[]
  enKeys: ReadonlySet<string>
  zhKeys: ReadonlySet<string>
}): { enMissing: string[]; zhMissing: string[] } {
  const enMissing = input.criticalKeys.filter(key => !input.enKeys.has(key)).sort()
  const zhMissing = input.criticalKeys.filter(key => !input.zhKeys.has(key)).sort()
  return { enMissing, zhMissing }
}

describe('selection-toolbar-critical-keys 契约', () => {
  it('红探针：缺键时 findMissing 非空（断言有效）', () => {
    const { enMissing, zhMissing } = findMissingCriticalLocaleKeys({
      criticalKeys: ['context_menu_save_selection', 'selection_toolbar_probe_missing_key_zzz'],
      enKeys: new Set(['context_menu_save_selection']),
      zhKeys: new Set(['context_menu_save_selection'])
    })
    expect(enMissing).toEqual(['selection_toolbar_probe_missing_key_zzz'])
    expect(zhMissing).toEqual(['selection_toolbar_probe_missing_key_zzz'])
  })

  it('critical keys 在 en/zh_CN messages 均存在且 message 非空', () => {
    const enMessages = loadMessages(enPath)
    const zhMessages = loadMessages(zhPath)
    const enKeys = new Set(Object.keys(enMessages))
    const zhKeys = new Set(Object.keys(zhMessages))
    const critical = [...SELECTION_TOOLBAR_CRITICAL_MESSAGE_KEYS]

    expect(critical.length).toBeGreaterThan(10)
    expect(critical).toContain('context_menu_save_selection')
    expect(critical).toContain('selection_toolbar_capture_echo_with_note')
    expect(critical).toContain('selection_toolbar_capture_echo_excerpt')

    expect(
      findMissingCriticalLocaleKeys({
        criticalKeys: critical,
        enKeys,
        zhKeys
      })
    ).toEqual({ enMissing: [], zhMissing: [] })

    const enSubset: LocaleMessages = {}
    const zhSubset: LocaleMessages = {}
    for (const key of critical) {
      const enEntry = enMessages[key]
      const zhEntry = zhMessages[key]
      if (enEntry) enSubset[key] = enEntry
      if (zhEntry) zhSubset[key] = zhEntry
    }
    expect(findEmptyLocaleMessages(enSubset)).toEqual([])
    expect(findEmptyLocaleMessages(zhSubset)).toEqual([])
  })
})
