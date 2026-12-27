/**
 * 导出包裹确认中间态契约：新尺寸、停住核对、confirm 飞走回调、cancel 不下载、RM 直达等确认。
 */
import { readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const vue = readFileSync(resolve(import.meta.dirname, 'ExportParcelRitual.vue'), 'utf8')
const host = readFileSync(resolve(import.meta.dirname, 'ExportParcelRitualHost.vue'), 'utf8')
const hook = readFileSync(resolve(import.meta.dirname, 'use-export-parcel-ritual.ts'), 'utf8')
const settings = readFileSync(
  resolve(import.meta.dirname, '../pages/settings/use-settings-page-data.ts'),
  'utf8'
)
const vault = readFileSync(resolve(import.meta.dirname, '../pages/vault/Vault.vue'), 'utf8')
const meta = readFileSync(resolve(import.meta.dirname, 'export-parcel-ritual-meta.ts'), 'utf8')

const LAYOUT_ANIM_PROPS =
  /\b(?:transition|animation)\s*:[^;]*(?:\bwidth\b|\bheight\b|\btop\b|\bleft\b|\bright\b|\bbottom\b|\binset\b|\bmargin\b|\bpadding\b)/i

describe('ExportParcelRitual 契约', () => {
  it('新尺寸：舞台 aspect 308/312；容器 328 + 窄面 max-width calc(100vw - 32px)', () => {
    expect(vue).toContain('viewBox="0 0 308 312"')
    expect(vue).toContain('aspect-ratio: 308 / 312')
    expect(vue).toContain('width: 328px')
    expect(vue).toContain('max-width: calc(100vw - 32px)')
    expect(vue).toContain('data-testid="export-parcel-ritual-stage"')
  })

  it('全局居中 dialog 模态 + 轻遮罩；Esc 取消、遮罩点击不取消', () => {
    expect(vue).toContain('<dialog')
    expect(vue).toContain('showModal')
    expect(vue).toContain('closedby="closerequest"')
    expect(vue).toContain('aria-modal="true"')
    expect(vue).toContain('onDialogCancel')
    expect(vue).toContain('justify-content: center')
    expect(vue).toContain('align-items: center')
    expect(vue).toContain('::backdrop')
    expect(vue).toContain('var(--overlay-scrim)')
    expect(vue).not.toContain('export-parcel-ritual--floating')
    expect(vue).not.toContain("placement?: 'floating'")
  })

  it('零 layout 动画；will-change 仅 panel--animating 期', () => {
    const style = vue.match(/<style scoped>([\s\S]*?)<\/style>/)?.[1] ?? ''
    expect(style).not.toMatch(LAYOUT_ANIM_PROPS)
    expect(vue).toContain("export-parcel-ritual__panel--animating': isAnimating")
    expect(style).toMatch(
      /\.export-parcel-ritual__panel--animating[\s\S]*will-change:\s*transform,\s*opacity/
    )
    expect(style).not.toMatch(/\.epr-slip\s*\{[^}]*will-change/)
    expect(vue).toContain('el.animate(')
  })

  it('停住核对：awaiting-confirm + confirm/cancel testid；打开焦点进确认钮；Esc 取消', () => {
    expect(vue).toContain("'awaiting-confirm'")
    expect(vue).toContain('applySealedReadyState')
    expect(vue).toContain('focusConfirmButton')
    expect(vue).toContain('confirmBtnRef')
    expect(vue).toContain('data-testid="export-parcel-ritual-confirm"')
    expect(vue).toContain('data-testid="export-parcel-ritual-cancel"')
    expect(vue).toContain('data-testid="export-parcel-ritual-skip"')
    expect(vue).toContain('handleCancel')
    expect(vue).toMatch(/function onDialogCancel[\s\S]*?handleCancel\(\)/)
  })

  it('confirm 自居中飞视口右上角后回调；RM 直达等确认；skip 只定格不下载', () => {
    expect(vue).toContain("finishOnce('confirmed')")
    expect(vue).toContain("emit('confirm')")
    expect(vue).toContain('resolveDispatchFlightDelta')
    expect(vue).toContain('getBoundingClientRect')
    expect(vue).toContain('innerWidth')
    expect(vue).toContain('DISPATCH_CORNER_INSET_PX')
    expect(vue).not.toContain('translate(194px, -168px)')
    expect(vue).toContain('prefersReducedMotion()')
    expect(vue).toMatch(/prefersReducedMotion\(\)[\s\S]{0,80}applySealedReadyState/)
    expect(vue).toContain('handleSkipIntro')
    const skipBody = vue.match(/function handleSkipIntro\(\): void \{([\s\S]*?)\n\}/)?.[1]
    expect(skipBody).toContain('applySealedReadyState()')
    expect(skipBody).not.toContain('finishOnce')
  })

  it('motion 直引 var(--motion-*)；无本地 --epr-dur/--epr-ease 转发；无 hex 字面量色板', () => {
    expect(vue).toContain('var(--motion-duration-fast)')
    expect(vue).toContain('var(--motion-duration-short)')
    expect(vue).toContain('var(--motion-easing-standard)')
    expect(vue).not.toContain('--epr-dur-')
    expect(vue).not.toContain('--epr-ease-')
    const style = vue.match(/<style scoped>([\s\S]*?)<\/style>/)?.[1] ?? ''
    expect(style).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(style).not.toMatch(/font-size:\s*\d/)
    expect(style).toContain('var(--text-parcel-')
    expect(style).toContain('var(--epr-')
  })

  it('labels 经 Host 传入；收件人解析在 meta', () => {
    expect(host).toContain('buildExportParcelRitualLabels')
    expect(host).toContain(':labels="labels"')
    expect(host).toContain('@confirm="confirmExportParcelRitual"')
    expect(host).toContain('@cancel="cancelExportParcelRitual"')
    expect(meta).toContain('resolveExportParcelRecipientName')
    expect(meta).toContain('export_parcel_ritual_to_anonymous')
  })

  it('流程反转：prepare/confirm/cancel + pending blob；失败不 prepare', () => {
    expect(hook).toContain('prepareExportParcelRitual')
    expect(hook).toContain('confirmExportParcelRitual')
    expect(hook).toContain('cancelExportParcelRitual')
    expect(hook).toContain('pendingBlob')
    expect(hook).toContain('downloadBlobFile')
    expect(settings).toContain('prepareLocalMemoryBackup')
    expect(settings).toContain('prepareExportParcelRitual')
    expect(settings).not.toContain('downloadLocalMemoryBackup')
    expect(settings).toContain("showToastError(t('settings_error_local_export'))")
    expect(settings).not.toMatch(
      /showToastError\(t\('settings_error_local_export'\)\)[\s\S]{0,160}prepareExportParcelRitual/
    )
    expect(vault).toContain('prepareDetailExport')
    expect(vault).toContain('prepareExportParcelRitual')
    expect(vault).toContain('ExportParcelRitualHost')
    expect(vault).toContain("showToastError(t('error_detail_export_operation_failed'))")
  })

  it('ui/ 无旧 package-ritual 文件名；parcel meta 格式化在', () => {
    expect(meta).toContain('formatExportParcelByteSize')
    expect(meta).toContain('formatExportParcelDate')
    expect(meta).toContain('buildExportParcelRitualLabel')
    const uiNames = readdirSync(import.meta.dirname)
    expect(uiNames.filter(n => /package-ritual/i.test(n))).toEqual([])
  })
})
