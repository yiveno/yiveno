/**
 * 删除碎纸 · UI 接线契约（Vault / Detail / locales）。
 * 随 UI 面合入；非 UI pathspec commit 可不带本文件。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const vault = readFileSync(resolve(import.meta.dirname, '../pages/vault/Vault.vue'), 'utf8')
const detail = readFileSync(resolve(import.meta.dirname, '../pages/detail/Detail.vue'), 'utf8')
const excerptList = readFileSync(
  resolve(import.meta.dirname, '../pages/vault/ExcerptVaultList.vue'),
  'utf8'
)
const treeRow = readFileSync(
  resolve(import.meta.dirname, '../pages/vault/BookmarkVaultTreeRow.vue'),
  'utf8'
)
const en = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../public/_locales/en/messages.json'), 'utf8')
) as Record<string, { message?: string }>
const zh = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../public/_locales/zh_CN/messages.json'), 'utf8')
) as Record<string, { message?: string }>

describe('delete-shredder-ritual UI 接线契约', () => {
  it('Vault / Detail 接入判定、防重拉门控、详情零隐藏与 600ms 自动返回重点本', () => {
    expect(vault).toContain('runVaultDeleteShredder')
    expect(vault).toContain('delete-shredder-vault-orchestrate')
    expect(vault).toContain('markVaultShredFailed')
    expect(vault).toContain('dsr-row-failed')
    expect(vault).toContain('deferredVaultRefreshAfterShred')
    expect(vault).toContain('shreddingDelete.value')
    expect(vault).toContain('handleShredEscapeKeydown')
    expect(detail).toContain('interfaceAnimationEnabled()')
    expect(detail).toContain('DetailShredderRitual')
    expect(detail).toContain("shredApiOutcome.value = 'failure'")
    expect(detail).toContain('finishShredRestored')
    expect(detail).toContain('detail_delete_confirm_notes')
    expect(detail).toContain('detail-title-actions--shredding')
    expect(detail).toContain('returnToExtensionVaultAfterDelete')
    expect(detail).toContain('writeDetailDeleteSuccessNotice')
    expect(detail).toContain('DETAIL_DELETE_AUTO_RETURN_DELAY_MS')
    expect(detail).toContain('finishShredSuccess(true)')
    expect(detail).toContain('finishShredSuccess(false)')
    expect(detail).not.toContain('detail-deleted-empty')
    expect(detail).not.toContain("viewState.value = 'deleted'")
    expect(detail).not.toContain('detail_deleted_title')
    expect(detail).not.toMatch(/\.detail-article--shredding\s*\{[^}]*visibility:\s*hidden/)
    expect(vault).toContain('consumeDetailDeleteSuccessNotice')
    expect(vault).toContain('DETAIL_DELETE_SUCCESS_NOTICE_KEY')
    expect(vault).toContain("showToastSuccess(t('vault_delete_success'))")
  })

  it('确认文案不可恢复口径（中英）与返回重点本删除成功提示', () => {
    const enBody = en.vault_batch_delete_confirm_body?.message ?? ''
    const zhBody = zh.vault_batch_delete_confirm_body?.message ?? ''
    expect(enBody.toLowerCase()).toMatch(/cannot be undone|permanently/)
    expect(zhBody).toMatch(/不可恢复|永久粉碎/)
    const enDetail = en.detail_delete_confirm?.message ?? ''
    const zhDetail = zh.detail_delete_confirm?.message ?? ''
    expect(enDetail.toLowerCase()).toMatch(/cannot be undone|permanently/)
    expect(zhDetail).toMatch(/不可恢复|永久粉碎/)
    expect(en.detail_delete_confirm_notes?.message).toMatch(/notes/i)
    expect(zh.detail_delete_confirm_notes?.message).toMatch(/批注/)
    expect(zh.vault_delete_success?.message).toBe('删除成功')
    expect(en.vault_delete_success?.message?.trim().length).toBeGreaterThan(0)
  })

  it('书签行同口径 data-memory-item-id', () => {
    expect(excerptList).toContain('data-memory-item-id')
    expect(treeRow).toContain('data-memory-item-id')
    expect(vault).toContain('type_label_bookmark')
  })
})
