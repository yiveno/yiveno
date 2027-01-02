/**
 * 0101-21 批量删除真实进度契约：
 * - 分子只随完成事件增（成功+失败）
 * - 分母=选中数
 * - 失败计数 >0 才显
 * - 批末盘点恰一次（suppress→flush）
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  shouldShowVaultBatchDeleteFailCount,
  vaultBatchDeleteProgressRatio
} from '@/pages/vault/vault-batch-delete-progress'

const vaultVue = readFileSync(resolve(import.meta.dirname, 'Vault.vue'), 'utf8')
const repairBarVue = readFileSync(
  resolve(import.meta.dirname, 'VaultExcerptMediaRepairBar.vue'),
  'utf8'
)
const orchestrateTs = readFileSync(
  resolve(import.meta.dirname, '../../ui/delete-shredder-vault-orchestrate.ts'),
  'utf8'
)
const handlerTs = readFileSync(
  resolve(import.meta.dirname, '../../background/handlers/memory-handler.ts'),
  'utf8'
)

describe('vault-batch-delete-progress 纯函数', () => {
  it('分母=选中数，分子/分母成比；非法分母为 0', () => {
    expect(vaultBatchDeleteProgressRatio(0, 5)).toBe(0)
    expect(vaultBatchDeleteProgressRatio(2, 5)).toBe(0.4)
    expect(vaultBatchDeleteProgressRatio(5, 5)).toBe(1)
    expect(vaultBatchDeleteProgressRatio(9, 5)).toBe(1)
    expect(vaultBatchDeleteProgressRatio(1, 0)).toBe(0)
  })

  it('失败数 >0 才显红字', () => {
    expect(shouldShowVaultBatchDeleteFailCount(0)).toBe(false)
    expect(shouldShowVaultBatchDeleteFailCount(2)).toBe(true)
    expect(shouldShowVaultBatchDeleteFailCount(-1)).toBe(false)
  })
})

describe('0101-21 批删进度 / 盘点接线契约', () => {
  it('编排 onProgress：done = 成功+失败；仅结算后 emit', () => {
    expect(orchestrateTs).toContain(
      'hooks.onProgress?.(successCount + failCount, total, failCount)'
    )
    expect(orchestrateTs).toContain('const emitProgress = (): void =>')
    expect(orchestrateTs).not.toMatch(/setInterval\s*\(/)
    expect(orchestrateTs).not.toMatch(/onProgress\?\.\(successCount,\s*total/)
  })

  it('Vault：进度条由 onProgress 驱动；无定时器假推进', () => {
    expect(vaultVue).toContain('onProgress:')
    expect(vaultVue).toContain('batchDeleteProgressDone.value')
    expect(vaultVue).toContain('data-testid="vault-batch-delete-progress"')
    expect(vaultVue).toContain('vault_batch_delete_progress')
    expect(vaultVue).toContain('vault_batch_delete_progress_failed')
    expect(vaultVue).toContain('abortVaultBatchDelete')
    expect(vaultVue).toContain('cancel-while-loading')
    expect(vaultVue).toContain('vault_batch_delete_abort')
    expect(vaultVue).toContain('enterBatchDeleteAbortedState')
    expect(vaultVue).not.toMatch(/batchDeleteProgressDone\.value\s*\+=\s*1/)
    expect(vaultVue).not.toMatch(/setInterval[\s\S]{0,80}batchDeleteProgress/)
  })

  it('多条批删抑制逐条 revision bump；批末 bump 恰一次', () => {
    expect(vaultVue).toContain('suppressVaultRevisionBump: true')
    expect(vaultVue).toContain('bumpMemoryVaultRevisionSignal')
    expect(vaultVue).toContain('isMultiBatch && batchNeedsRevisionBump')
    expect(handlerTs).toContain('suppressVaultRevisionBump')
    expect(handlerTs).toContain('handleBumpMemoryVaultRevision')
    expect(handlerTs).toMatch(
      /if \(input\.suppressVaultRevisionBump !== true\)[\s\S]*?bumpMemoryVaultRevision/
    )
  })

  it('媒体条：批删 suppress 期间推迟盘点，落回后 force 恰一次', () => {
    expect(repairBarVue).toContain('VAULT_BATCH_DELETE_SUPPRESS_INVENTORY_KEY')
    expect(repairBarVue).toContain('deferredInventoryAfterBatchDelete')
    expect(repairBarVue).toContain('suppressInventoryDuringBatchDelete?.value === true')
    expect(repairBarVue).toMatch(
      /wasSuppressing && !suppressing && deferredInventoryAfterBatchDelete/
    )
    expect(repairBarVue).toContain('void refreshInventory(true)')
    expect(vaultVue).toContain('suppressMediaInventoryDuringBatchDelete.value = isMultiBatch')
  })

  it('单条删除不 suppress bump / 不 suppress 盘点', () => {
    expect(vaultVue).toContain('const isMultiBatch = ids.length > 1')
    expect(vaultVue).toContain('...(isMultiBatch ? { suppressVaultRevisionBump: true } : {})')
    expect(vaultVue).toContain('suppressMediaInventoryDuringBatchDelete.value = isMultiBatch')
  })
})
