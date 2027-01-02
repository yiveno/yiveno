/**
 * 按钮四状态批3：表面 :active + 失败重试收口契约。
 * RecallConversation / PricingPage 会话重试不动（负向锁）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const pages = resolve(import.meta.dirname)
const vault = resolve(pages, 'vault')
const detail = resolve(pages, 'detail')
const settings = resolve(pages, 'settings')
const sidepanel = resolve(pages, 'sidepanel')

function read(abs: string): string {
  return readFileSync(abs, 'utf8')
}

describe('批3 · 删除确认成功前不提前关', () => {
  it('Vault：碎纸前不再 dismiss；失败只写确认框 deleteConfirmError，无底部重复失败横幅', () => {
    const vue = read(resolve(vault, 'Vault.vue'))
    const fn = vue.slice(
      vue.indexOf('async function confirmDeleteMemoryItem'),
      vue.indexOf('function handleOpenBookmark')
    )
    expect(fn).not.toMatch(/dismissDeleteConfirmAfterSuccess\(\)\s*\n\s*try/)
    expect(fn).toContain('deleteConfirmError.value = failMsg')
    expect(vue).not.toContain('vault-delete-shredder-fail')
    expect(vue).not.toContain('shredFailBanner')
    expect(vue).not.toContain('retryShredFailedDeletes')
    expect(vue).toMatch(/:loading="batchDeleting"/)
  })

  it('Detail：确认后先 API，失败写 deleteConfirmError 留窗', () => {
    const vue = read(resolve(detail, 'Detail.vue'))
    const fn = vue.slice(
      vue.indexOf('async function confirmDelete()'),
      vue.indexOf('function handleDelete()')
    )
    expect(fn).not.toMatch(/deleteConfirmOpen\.value\s*=\s*false\s*\n\s*\n\s*shredApiOutcome/)
    expect(fn).toContain('deleteConfirmError.value = msg')
    expect(fn).toContain('deleteConfirmOpen.value = false')
    expect(vue).toMatch(/:loading="deleting"/)
  })

  it('Note：成功前不关；失败绑 :error', () => {
    const vue = read(resolve(detail, 'DetailNoteTimeline.vue'))
    const fn = vue.slice(
      vue.indexOf('async function confirmDeleteNote'),
      vue.indexOf('async function toggleBody')
    )
    expect(fn.indexOf('await commitDelete')).toBeLessThan(
      fn.indexOf('deleteConfirmOpen.value = false')
    )
    expect(fn).toContain('deleteConfirmError.value = loadError.value')
    expect(vue).toMatch(/:error="deleteConfirmError/)
  })
})

describe('批3 · 导入/恢复保留文件引用', () => {
  it('导入失败重试走 retryLastIngest（保留 lastIngestFiles）', () => {
    const hook = read(resolve(vault, 'use-import-highlights.ts'))
    expect(hook).toContain('lastIngestFiles')
    expect(hook).toContain('function retryLastIngest')
    const modal = read(resolve(vault, 'ImportHighlightsModal.vue'))
    expect(modal).toContain('@click="retryLastIngest"')
    expect(modal).not.toMatch(/phase === 'error'[\s\S]{0,200}@click="resetToIdle"/)
  })

  it('恢复失败保留 pendingRestoreFile + restoreError；钮可切重试', () => {
    const data = read(resolve(settings, 'use-settings-page-data.ts'))
    expect(data).toContain('pendingRestoreFile')
    expect(data).toContain('restoreError')
    expect(data).toContain('async function retryRestoreBackupFile')
    const panels = read(resolve(settings, 'SettingsSectionPanels.vue'))
    expect(panels).toContain('data-testid="settings-restore-backup"')
    expect(panels).toMatch(/restoreError && pendingRestoreFile/)
  })
})

describe('批3 · 表面 :active 12%', () => {
  it('Composer send/voice、卡操作钮、GS shuffle/suggestion 有 :active:not(:disabled)', () => {
    const composer = read(resolve(sidepanel, 'components/RecallComposer.vue'))
    expect(composer).toContain('.recall-send-button:active:not(:disabled)')
    expect(composer).toContain('.recall-voice-button:active:not(:disabled)')
    const excerpt = read(resolve(vault, 'ExcerptVaultList.vue'))
    expect(excerpt).toContain('.excerpt-card-act-btn:active:not(:disabled)')
    const card = read(resolve(sidepanel, 'RecallResultCard.vue'))
    expect(card).toContain('.recall-card-act-btn:active:not(:disabled)')
    const gs = read(resolve(pages, 'getting-started/GettingStartedRecallPanel.vue'))
    expect(gs).toContain('.gs-recall__oral-shuffle:active:not(:disabled)')
    expect(gs).toContain('.gs-recall__suggestion:active:not(:disabled)')
  })
})

describe('批3 · 负向：会话重试面不动', () => {
  it('RecallConversation 仍用 AppButton action_retry', () => {
    const vue = read(resolve(sidepanel, 'components/RecallConversation.vue'))
    expect(vue).toMatch(/turn\.tone === 'error' && turn\.retryClue/)
    expect(vue).toContain("t('action_retry')")
  })
})
