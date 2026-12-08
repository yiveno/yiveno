/**
 * 官网 Account 页 Batch D（UIUX-21/22/23/24/35）源码契约。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const accountSource = readFileSync(resolve(import.meta.dirname, 'AccountPage.vue'), 'utf8')
const pagesCss = readFileSync(resolve(import.meta.dirname, '../styles/pages.css'), 'utf8')

describe('AccountPage Batch D（UIUX-21/22/23/24/35）', () => {
  it('UIUX-21：三弹窗有 aria-describedby、焦点陷阱绑定，遮罩 z-index 高于 --z-nav', () => {
    expect(accountSource).toContain('bindModalFocusTrap')
    expect(accountSource).toContain('aria-describedby')
    expect(accountSource).toContain('signOutDescId')
    expect(accountSource).toContain('revokeDescId')
    expect(accountSource).toContain('switchDescId')
    const overlayBlock = accountSource.match(/\.account__dialog-overlay\s*\{[\s\S]*?\}/)?.[0]
    expect(overlayBlock).toBeTruthy()
    expect(overlayBlock).toContain('calc(var(--z-nav) + 10)')
    expect(overlayBlock).not.toMatch(/z-index:\s*40/)
  })

  it('UIUX-22：.account__name 可 anywhere 换行；无 displayName 时 meta 不重复邮箱', () => {
    const nameBlock = accountSource.match(/\.account__name\s*\{[\s\S]*?\}/)?.[0]
    expect(nameBlock).toContain('overflow-wrap: anywhere')
    expect(accountSource).toContain('showIdentityEmailInMeta')
    expect(accountSource).toContain('v-if="showIdentityEmailInMeta"')
  })

  it('UIUX-23：meta / section-label 使用 --muted（≥4.5:1），不用 --sage-muted', () => {
    const metaBlock = accountSource.match(/\.account__meta\s*\{[\s\S]*?\}/)?.[0]
    const labelBlock = accountSource.match(/\.account__section-label\s*\{[\s\S]*?\}/)?.[0]
    expect(metaBlock).toContain('color: var(--muted)')
    expect(metaBlock).not.toContain('--sage-muted')
    expect(labelBlock).toContain('color: var(--muted)')
    expect(labelBlock).not.toContain('--sage-muted')
  })

  it('UIUX-24：subscription.status 经本地化映射，不直接插值枚举', () => {
    expect(accountSource).toContain('subscriptionStatusLabel')
    expect(accountSource).toContain('subscriptionStatusMessageKey')
    expect(accountSource).not.toMatch(/\{\{\s*subscription\.status\s*\}\}/)
  })

  it('UIUX-35：重命名聚焦/Escape、障碍名含设备名、撤销 danger 视觉', () => {
    expect(accountSource).toContain('renameInputRef')
    expect(accountSource).toContain('renameTriggerEl')
    expect(accountSource).toContain('account.devices_rename_aria')
    expect(accountSource).toContain('account.devices_revoke_aria')
    expect(accountSource).toContain('ui-btn--danger')
    expect(accountSource).toMatch(/if \(renamingDeviceId\.value\)/)
    expect(pagesCss).toContain('.ui-btn--danger')
  })
})
