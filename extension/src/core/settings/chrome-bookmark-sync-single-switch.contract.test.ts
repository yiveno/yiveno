/**
 * ADR-031 书签单一同步 · 防回潮契约（批 5）。
 * 每条含红灯探针 + 生产扫描绿灯；关 sync 停 ensure 引用批 1/4 既有单测。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

import { parseUserSettings, DEFAULT_USER_SETTINGS } from '@/core/settings/user-settings'

const REPO_ROOT = join(import.meta.dirname, '../../../..')
const SETTINGS_PANELS = join(REPO_ROOT, 'extension/src/pages/settings/SettingsSectionPanels.vue')
const SETTINGS_PAGE = join(REPO_ROOT, 'extension/src/pages/settings/use-settings-page.ts')
const EN_MESSAGES = join(REPO_ROOT, 'extension/public/_locales/en/messages.json')
const ZH_MESSAGES = join(REPO_ROOT, 'extension/public/_locales/zh_CN/messages.json')
const IMPORT_SERVICE_TEST = join(
  REPO_ROOT,
  'extension/src/application/capture/import-chrome-bookmarks-service.test.ts'
)

/** 去掉行注释 / 块注释后的源码（粗切）。 */
function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '\n').replace(/(^|[^:])\/\/.*$/gm, '$1')
}

/** 用户面「导入现有 / 重新导入 / 一次性」回潮字面（去注释后）。 */
function findUserFacingImportCtaHits(source: string): string[] {
  const code = stripComments(source)
  const hits: string[] = []
  const patterns: RegExp[] = [
    /Import existing/gi,
    /Re-?import/gi,
    /one-?time import/gi,
    /重新导入/g,
    /导入现有/g,
    /一次性导入/g,
    /settings_chrome_bookmark_import_/g,
    /settings_.*reimport/gi,
    /handleChromeBookmarkImport\b/g,
    /runChromeBookmarkReimport\b/g
  ]
  for (const re of patterns) {
    for (const match of code.matchAll(re)) {
      hits.push(match[0])
    }
  }
  return hits
}

describe('ADR-031 书签单一同步契约', () => {
  it('红灯：合成「导入现有」文案 / 死 CTA 标识符会被探针命中', () => {
    const red = `
      <button>Import existing bookmarks</button>
      <span>重新导入</span>
      handleChromeBookmarkImport()
      settings_chrome_bookmark_import_button
    `
    const hits = findUserFacingImportCtaHits(red)
    expect(hits.some(h => /Import existing/i.test(h))).toBe(true)
    expect(hits).toContain('重新导入')
    expect(hits).toContain('handleChromeBookmarkImport')
    expect(hits.some(h => h.includes('settings_chrome_bookmark_import_'))).toBe(true)
  })

  it('绿灯：Settings 书签区无导入按钮 / 一次性用户面文案；仅 sync 开关', () => {
    const panels = readFileSync(SETTINGS_PANELS, 'utf8')
    const page = readFileSync(SETTINGS_PAGE, 'utf8')
    const panelsCode = stripComments(panels)
    const pageCode = stripComments(page)

    expect(findUserFacingImportCtaHits(panels)).toEqual([])
    expect(findUserFacingImportCtaHits(page)).toEqual([])

    // 唯一用户面开关 = chromeBookmarkSyncEnabled / settings_toggle_chrome_bookmark_sync
    expect(panelsCode).toContain('settings_toggle_chrome_bookmark_sync')
    expect(panelsCode).toContain('chromeBookmarkSyncEnabled')
    expect(panelsCode).toContain('handleChromeBookmarkSyncToggle')
    // 不得再挂独立 ingest 开关或导入按钮 handler
    expect(panelsCode).not.toMatch(/chromeBookmarkIngestEnabled/)
    expect(panelsCode).not.toMatch(/handleChromeBookmarkIngest/)
    expect(pageCode).not.toMatch(/\bchromeBookmarkIngestEnabled\b/)
  })

  it('绿灯：en / zh_CN 无书签「导入现有 / 重新导入 / 一次性」用户面 key 文案', () => {
    const en = JSON.parse(readFileSync(EN_MESSAGES, 'utf8')) as Record<string, { message?: string }>
    const zh = JSON.parse(readFileSync(ZH_MESSAGES, 'utf8')) as Record<string, { message?: string }>

    const bannedKey = /bookmark.*(import_existing|reimport|one_time|ingest_toggle)/i
    const bannedMsg =
      /Import existing|Re-?import bookmarks|one-?time import|导入现有|重新导入|一次性导入/i

    for (const [locale, bag] of [
      ['en', en],
      ['zh_CN', zh]
    ] as const) {
      for (const [key, entry] of Object.entries(bag)) {
        if (!key.includes('bookmark') && !key.includes('chrome_bookmark')) {
          continue
        }
        expect(bannedKey.test(key), `${locale} key ${key}`).toBe(false)
        const msg = entry.message ?? ''
        expect(bannedMsg.test(msg), `${locale} ${key}: ${msg}`).toBe(false)
      }
    }

    // 同步开关 key 必须在场
    expect(en.settings_toggle_chrome_bookmark_sync?.message).toBeTruthy()
    expect(zh.settings_toggle_chrome_bookmark_sync?.message).toBeTruthy()
  })

  it('绿灯：默认双关；只导入存量映射为关；sync 权威', () => {
    expect(DEFAULT_USER_SETTINGS.chromeBookmarkSyncEnabled).toBe(false)
    expect(DEFAULT_USER_SETTINGS.chromeBookmarkIngestEnabled).toBe(false)

    const onlyIngest = parseUserSettings({
      chromeBookmarkIngestEnabled: true,
      chromeBookmarkSyncEnabled: false
    })
    expect(onlyIngest.chromeBookmarkSyncEnabled).toBe(false)
    expect(onlyIngest.chromeBookmarkIngestEnabled).toBe(false)

    const syncOn = parseUserSettings({ chromeBookmarkSyncEnabled: true })
    expect(syncOn.chromeBookmarkSyncEnabled).toBe(true)
    expect(syncOn.chromeBookmarkIngestEnabled).toBe(true)
  })

  it('引用：关同步停 ensure 由 import-chrome-bookmarks-service 批测锁定', () => {
    // 不重复跑 chrome mock；断言金标用例名仍在（批 1/4），防删测回潮
    const source = readFileSync(IMPORT_SERVICE_TEST, 'utf8')
    expect(source).toContain("it('书签同步未开时跳过 bulk 导入'")
    expect(source).toContain("it('关同步后 scheduleEnsure 不得触发补洞'")
  })
})
