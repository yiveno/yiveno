/**
 * 设置页 t() → 双语 messages 契约；含红探针证明缺键可被检出。
 */

import { describe, expect, it } from 'vitest'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readdirSync, readFileSync, statSync } from 'node:fs'

import {
  collectTLiteralKeysFromSources,
  extractTLiteralKeysFromSource,
  findMissingSettingsPageLocaleKeys
} from '@/infrastructure/i18n/settings-page-message-keys'

const extensionRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const settingsDir = join(extensionRoot, 'src/pages/settings')
const enPath = join(extensionRoot, 'public/_locales/en/messages.json')
const zhPath = join(extensionRoot, 'public/_locales/zh_CN/messages.json')

function listSettingsSources(dir: string): string[] {
  const out: string[] = []
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const full = join(d, name)
      const st = statSync(full)
      if (st.isDirectory()) {
        walk(full)
        continue
      }
      if (/\.(vue|ts)$/.test(name) && !/\.test\.ts$/.test(name)) {
        out.push(readFileSync(full, 'utf8'))
      }
    }
  }
  walk(dir)
  return out
}

describe('settings-page-message-keys', () => {
  it('extractTLiteralKeysFromSource 收字面 key', () => {
    const keys = extractTLiteralKeysFromSource(
      `t('settings_account_devices_heading'); t("action_retry"); t(dynamicKey)`
    )
    expect(keys).toEqual(['action_retry', 'settings_account_devices_heading'])
  })

  it('红探针：缺键时 findMissing 非空（断言有效）', () => {
    const { enMissing, zhMissing } = findMissingSettingsPageLocaleKeys({
      referencedKeys: ['settings_account_devices_heading', 'settings_page_probe_missing_key_zzz'],
      enKeys: new Set(['settings_account_devices_heading']),
      zhKeys: new Set(['settings_account_devices_heading'])
    })
    expect(enMissing).toEqual(['settings_page_probe_missing_key_zzz'])
    expect(zhMissing).toEqual(['settings_page_probe_missing_key_zzz'])
  })

  it('设置页全部 t() 字面 key 在 en/zh_CN messages 存在', () => {
    const en = new Set(Object.keys(JSON.parse(readFileSync(enPath, 'utf8')) as object))
    const zh = new Set(Object.keys(JSON.parse(readFileSync(zhPath, 'utf8')) as object))
    const referenced = collectTLiteralKeysFromSources(listSettingsSources(settingsDir))
    expect(referenced.length).toBeGreaterThan(20)
    expect(referenced).toContain('settings_account_devices_heading')
    expect(referenced).toContain('settings_account_devices_load_failed')
    const missing = findMissingSettingsPageLocaleKeys({
      referencedKeys: referenced,
      enKeys: en,
      zhKeys: zh
    })
    expect(missing).toEqual({ enMissing: [], zhMissing: [] })
  })
})
