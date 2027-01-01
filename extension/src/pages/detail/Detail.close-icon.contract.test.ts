/**
 * 详情摘录正文下：复制旁关闭页纯 icon（lucide x / close）；走现有回本关页，无确认弹窗。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const vue = readFileSync(resolve(import.meta.dirname, 'Detail.vue'), 'utf8')
const pages = readFileSync(
  resolve(import.meta.dirname, '../../infrastructure/browser/extension-pages.ts'),
  'utf8'
)

describe('Detail 复制旁关闭 icon 契约', () => {
  it('正文下 copy-row：复制旁 close 纯 icon + common_close title/aria；点之 closeDetailPage', () => {
    expect(vue).toMatch(
      /detail-excerpt-copy-row[\s\S]*?detail_copy_original[\s\S]*?detail-close[\s\S]*?common_close[\s\S]*?@click="closeDetailPage"[\s\S]*?name="close"/
    )
    expect(vue).toContain("t('common_close')")
    expect(vue).toContain('returnToExtensionVaultAndCloseCurrent')
    // 关闭入口不得另开确认弹窗
    const closeFn = vue.match(
      /async function closeDetailPage\(\): Promise<void> \{[\s\S]*?\n\}/
    )?.[0]
    expect(closeFn).toBeTruthy()
    expect(closeFn).not.toMatch(/confirm|Confirm|deleteConfirm/)
  })

  it('关页与删除后返回共用 returnToExtensionVaultAndCloseCurrent', () => {
    expect(pages).toContain('export async function returnToExtensionVaultAndCloseCurrent')
    expect(pages).toMatch(
      /returnToExtensionVaultAfterDelete[\s\S]*?returnToExtensionVaultAndCloseCurrent/
    )
  })
})
