/**
 * 契约：全选不得再物化匹配全集 ID；选中态须走 mode / 排除集。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = join(import.meta.dirname, '../../..')

describe('vault-batch-selection-mode contract', () => {
  it('Vault.vue 全选不拉 LIST_SELECTABLE / SEARCH 物化全集，改走 selection-state', () => {
    const source = readFileSync(join(ROOT, 'src/pages/vault/Vault.vue'), 'utf8')
    expect(source).toContain('vault-batch-selection-state')
    expect(source).toContain('applyVaultBatchSelectAllOrClearMode')
    expect(source).toContain('invertVaultBatchSelection')
    expect(source).toContain('countVaultBatchSelectionRemote')
    expect(source).toContain('deleteVaultBatchSelectionChunk')
    expect(source).not.toContain('fetchVaultBatchSelectableExcerptIdsByCursor')
    expect(source).not.toContain('fetchVaultBatchMatchingSelectableIds')
    expect(source).not.toContain('listSelectableExcerptIds(')
    expect(source).not.toContain('fetchedMatchingSelectableIds')
    expect(source).not.toContain('applyVaultBatchSelectAllOrClear(')
  })

  it('搜索分块删除走 destructiveSearchRescan（恒 offset 0）', () => {
    const handler = readFileSync(join(ROOT, 'src/background/handlers/memory-handler.ts'), 'utf8')
    const scan = readFileSync(
      join(ROOT, 'src/application/vault/vault-batch-selection-scan.ts'),
      'utf8'
    )
    expect(handler).toContain('destructiveSearchRescan: true')
    expect(scan).toContain('destructiveSearchRescan')
    expect(scan).toContain('恒 offset 0')
  })

  it('列表勾选支持行级 isRowSelected（水位）', () => {
    const source = readFileSync(join(ROOT, 'src/pages/vault/ExcerptVaultList.vue'), 'utf8')
    expect(source).toContain('isRowSelected')
    expect(source).toMatch(/isDetailExportSelected\(row\)/)
  })
})
