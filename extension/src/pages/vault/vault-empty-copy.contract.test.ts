/**
 * 金库三 tab 空状态文案：事实陈述，不含云同步 / 书签同步类预设原因。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { VAULT_TYPE_FILTERS } from '@/core/memory/vault-tabs'

const REPO_ROOT = join(import.meta.dirname, '../../../..')
const EN_MESSAGES = join(REPO_ROOT, 'extension/public/_locales/en/messages.json')
const ZH_MESSAGES = join(REPO_ROOT, 'extension/public/_locales/zh_CN/messages.json')

type MessagesJson = Record<string, { message?: string }>

function loadMessages(path: string): MessagesJson {
  return JSON.parse(readFileSync(path, 'utf8')) as MessagesJson
}

/** 空状态文案禁止出现的同步类词面（中英）。 */
const SYNC_REASON_PATTERNS: RegExp[] = [
  /cloud\s*sync/i,
  /sync\s*is\s*off/i,
  /turn\s*on\s*.*sync/i,
  /auto-?add/i,
  /云同步/,
  /书签同步/,
  /自动收录/,
  /开启.*同步/,
  /打开云同步/,
  /还没开云/
]

function assertNoSyncReasonWords(label: string, text: string): void {
  for (const pattern of SYNC_REASON_PATTERNS) {
    expect(text, `${label} 不得含同步类词（命中 ${pattern}）`).not.toMatch(pattern)
  }
}

describe('vault empty copy · 诚实无数据', () => {
  it('三 tab 空态 title/body 不含同步类预设原因（en + zh_CN）', () => {
    const en = loadMessages(EN_MESSAGES)
    const zh = loadMessages(ZH_MESSAGES)

    for (const def of VAULT_TYPE_FILTERS) {
      for (const [locale, bag] of [
        ['en', en],
        ['zh_CN', zh]
      ] as const) {
        const title = bag[def.emptyTitleKey]?.message ?? ''
        const body = bag[def.emptyBodyKey]?.message ?? ''
        expect(title.length, `${locale} ${def.emptyTitleKey}`).toBeGreaterThan(0)
        expect(body.length, `${locale} ${def.emptyBodyKey}`).toBeGreaterThan(0)
        assertNoSyncReasonWords(`${locale} ${def.emptyTitleKey}`, title)
        assertNoSyncReasonWords(`${locale} ${def.emptyBodyKey}`, body)
      }
    }
  })

  it('已删除 empty_vault_signed_in_sync_off_* 死键', () => {
    const en = loadMessages(EN_MESSAGES)
    const zh = loadMessages(ZH_MESSAGES)
    expect(en).not.toHaveProperty('empty_vault_signed_in_sync_off_title')
    expect(en).not.toHaveProperty('empty_vault_signed_in_sync_off_body')
    expect(zh).not.toHaveProperty('empty_vault_signed_in_sync_off_title')
    expect(zh).not.toHaveProperty('empty_vault_signed_in_sync_off_body')
  })
})
