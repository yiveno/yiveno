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
  it('约 2×：1× 几何 328 + zoom 整体等比；viewBox 308/312；窄面 vw/dvh 钳制', () => {
    expect(vue).toContain('viewBox="0 0 308 312"')
    expect(vue).toContain('aspect-ratio: 308 / 312')
    expect(vue).toContain('width: 328px')
    expect(vue).toContain(
      'zoom: min(2, calc((100vw - 32px) / 328px), calc((100dvh - 32px) / 404px))'
    )
    expect(vue).toContain('var(--text-parcel-wb-party)')
    expect(vue).toContain('var(--text-parcel-wb-val-strong)')
    expect(vue).toContain('var(--text-parcel-wb-mono)')
    expect(vue).not.toContain('100cqw')
    expect(vue).not.toContain('--epr-scale-base')
    expect(vue).not.toContain('container-type: inline-size')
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
    expect(style).not.toMatch(/^\.epr-slip\s*\{[^}]*will-change/m)
    expect(style).not.toMatch(/^\.epr-waybill-body\s*\{[^}]*will-change/m)
    expect(style).not.toMatch(/^\.epr-seal-stamp\s*\{[^}]*will-change/m)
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

  it('确认钮仅 awaiting-confirm（+起飞渐隐）渲染；封装期 hint 换语义；取消始终可点', () => {
    expect(vue).toContain('v-if="showConfirmButton"')
    expect(vue).toContain(
      'const showConfirmButton = computed(() => isAwaitingConfirm.value || isDispatching.value)'
    )
    expect(vue).toContain('activeFooterHint')
    expect(vue).toContain('packingHint')
    expect(vue).toContain('resolvedCopy.value.verifyHint')
    expect(meta).toContain('export_parcel_ritual_packing_hint')
    expect(meta).toContain('packingHint:')
    // 取消：起飞中才 disabled；封装期可点
    expect(vue).toMatch(
      /data-testid="export-parcel-ritual-cancel"[\s\S]*?:disabled="isDispatching"/
    )
  })

  it('已删半透预告旧轨；封装期面单与印章完全缺席且箱体固定原位；贴单+印章参数与预览一致', () => {
    // 禁止半透预告残留双轨
    expect(vue).not.toContain('WAYBILL_PREVIEW_OPACITY')
    expect(vue).not.toContain('epr-badge-bg')
    expect(vue).not.toContain('epr-wb-badge')

    // 封装期面单/阴影/纸面/印章/墨边均 opacity=0，箱体固定原位不偏移
    expect(vue).toMatch(/setPartStyle\('waybill',\s*'0',\s*'translate\(0px, 0px\) scale\(1\)'\)/)
    expect(vue).toMatch(
      /setPartStyle\('waybill-shadow',\s*'0',\s*'translate\(0px, 18px\) scale\(1\.28\)'\)/
    )
    expect(vue).toMatch(
      /setPartStyle\('waybill-body',\s*'0',\s*'translate\(0px, -6px\) scale\(1\.56\)'\)/
    )
    expect(vue).toMatch(/setPartStyle\('waybill-curl',\s*'0\.95',\s*'scale\(1\.38\)'\)/)
    expect(vue).toMatch(
      /setPartStyle\('seal-stamp',\s*'0',\s*'translate\(-10px, -28px\) rotate\(-14deg\) scale\(2\.05\)'\)/
    )
    expect(vue).toMatch(
      /setPartStyle\('seal-ink-bleed',\s*'0',\s*'rotate\(-8deg\) scale\(0\.94\)'\)/
    )

    // 物理贴单 350ms（panel+short）：正对零倾斜 1.56→压扁(1.036,0.942)→回弹(0.996,1.006)→1；无弹窗/箱体震动
    expect(vue).toContain('const tWaybillDur = MOTION_MS.panel + MOTION_MS.short // 350ms')
    expect(vue).toContain("transform: 'translate(0px, -6px) scale(1.56)'")
    expect(vue).toContain("transform: 'translate(0px, 2.2px) scaleX(1.036) scaleY(0.942)'")
    expect(vue).toContain("transform: 'translate(0px, -0.4px) scaleX(0.996) scaleY(1.006)'")
    expect(vue).not.toContain("transform: 'translate(0px, 2.2px) scale(1)'")
    expect(vue).not.toContain("transform: 'translate(0.7px, 2px) rotate(0.25deg) scaleY(0.992)'")
    expect(vue).not.toContain("transform: 'translate(-0.9px, 2.2px) rotate(-0.4deg) scaleY(0.992)'")

    // 印泥印章砸落 250ms（medium）：scale 2.05→0.95→1、倾角 -14°→-8° + 墨边微扩 + 印泥滤镜
    expect(vue).toContain('const tStampStart = tWaybillStart + tWaybillDur + MOTION_MS.fast')
    expect(vue).toContain('const tStampHit = tStampStart + MOTION_MS.short')
    expect(vue).toContain("transform: 'translate(-10px, -28px) rotate(-14deg) scale(2.05)'")
    expect(vue).toContain("transform: 'translate(0px, 1.5px) rotate(-7.5deg) scale(0.95)'")
    expect(vue).toContain("transform: 'translate(0px, 0px) rotate(-8deg) scale(1)'")
    expect(vue).toContain("transform: 'rotate(-8deg) scale(1.07)'")
    expect(vue).toContain('feDisplacementMap')
    expect(vue).toContain('var(--epr-stamp-ink)')
    expect(vue).toContain('var(--epr-stamp-halo)')
    expect(vue).toContain('var(--epr-stamp-paper-bite)')
    expect(vue).toContain('var(--text-parcel-stamp)')
    expect(vue).toContain('var(--text-parcel-stamp-en)')

    // 右上角不显示「待确认」角标；顶/底栏字号收小并独立于 1× --text-parcel-meta
    expect(vue).not.toContain('export-parcel-ritual__ready-tag')
    expect(vue).toContain('var(--text-parcel-chrome-title)')
    expect(vue).toContain('var(--text-parcel-chrome-body)')
    expect(vue).toContain('var(--text-parcel-chrome-hint)')
    expect(vue).toContain('transform="translate(0, -14)"')

    // 完成态定格参数与预览一致，槽位几何不变
    expect(vue).toMatch(
      /setPartStyle\('seal-stamp',\s*'0\.92',\s*'translate\(0px, 0px\) rotate\(-8deg\) scale\(1\)'\)/
    )
    expect(vue).toMatch(
      /setPartStyle\('seal-ink-bleed',\s*'0\.18',\s*'rotate\(-8deg\) scale\(1\.07\)'\)/
    )
    expect(vue).toContain('viewBox="0 0 308 312"')
    expect(vue).toContain('aspect-ratio: 308 / 312')
  })

  it('confirm：壳渐隐 + 只箱子飞右上角；cancel 整窗收尾；RM/skip', () => {
    expect(vue).toContain("finishOnce('confirmed')")
    expect(vue).toContain("emit('confirm')")
    expect(vue).toContain('resolveDispatchFlightDelta')
    expect(vue).toContain('resolveDispatchFlightEndDelta')
    expect(vue).toContain("queryPart('parcel-assembly')")
    expect(vue).toContain('getBoundingClientRect')
    expect(vue).toContain('DOWNLOAD_ICON_INSET_FROM_WINDOW_RIGHT_PX')
    expect(vue).toContain('resolveDispatchFlightEndDelta')
    expect(vue).toContain('export-parcel-ritual-flight')
    expect(vue).toContain('export-parcel-ritual--dispatching')
    expect(vue).toContain('export-parcel-ritual__panel--dispatching')
    expect(vue).toContain('MOTION_MS.panel')
    const confirmBody = vue.match(
      /function handleConfirm\(\): void \{([\s\S]*?)\n\}\n\n\/\*\* Esc/
    )?.[1]
    expect(confirmBody).toBeTruthy()
    expect(confirmBody).toContain("queryPart('parcel-assembly')")
    expect(confirmBody).toContain("queryPart('waybill')")
    expect(confirmBody).toContain('data-part="confetti"')
    expect(confirmBody).toContain('export-parcel-ritual__header')
    expect(confirmBody).toContain('export-parcel-ritual__footer')
    expect(confirmBody).toContain('trackAnim(\n    assembly,')
    expect(confirmBody).not.toContain('trackAnim(\n    card,')
    expect(vue).not.toContain('translate(194px, -168px)')
    expect(vue).toContain("finishOnce('cancelled')")
    const cancelBody = vue.match(/function handleCancel\(\): void \{([\s\S]*?)\n\}/)?.[1]
    expect(cancelBody).toContain("finishOnce('cancelled')")
    expect(cancelBody).not.toContain('resolveDispatchFlightDelta')
    expect(vue).toContain('interfaceAnimationEnabled()')
    expect(vue).toMatch(/!interfaceAnimationEnabled\(\)[\s\S]{0,80}applySealedReadyState/)
    expect(vue).toContain('handleSkipIntro')
    const skipBody = vue.match(/function handleSkipIntro\(\): void \{([\s\S]*?)\n\}/)?.[1]
    expect(skipBody).toContain('applySealedReadyState()')
    expect(skipBody).not.toContain('finishOnce')
  })

  it('confirm 飞出：800ms 三点；淡出 85%；endScale 0.35；Y 单调；终点带越界上限', () => {
    expect(vue).toContain('DISPATCH_FLIGHT_MS = MOTION_MS.slow * 2 + MOTION_MS.panel')
    expect(vue).toContain('DISPATCH_APEX_AT = 0.4')
    expect(vue).toContain('DISPATCH_FADE_START = 0.85')
    expect(vue).toContain('DISPATCH_END_SCALE = 0.35')
    expect(vue).toContain('DISPATCH_END_ROTATE_DEG = 8')
    const apexXFrac = Number(vue.match(/DISPATCH_APEX_X_FRAC = (0\.\d+)/)?.[1] ?? NaN)
    expect(apexXFrac).toBeGreaterThanOrEqual(0.35)
    expect(apexXFrac).toBeLessThanOrEqual(0.4)
    const apexYFrac = Number(vue.match(/DISPATCH_APEX_Y_FRAC = (0\.\d+)/)?.[1] ?? NaN)
    expect(apexYFrac).toBeGreaterThan(0)
    expect(apexYFrac).toBeLessThan(1)
    expect(vue).toContain('endTx * DISPATCH_APEX_X_FRAC')
    expect(vue).toContain('endTy * DISPATCH_APEX_Y_FRAC')
    expect(vue).toContain('offset: DISPATCH_APEX_AT')
    expect(vue).toContain('outerWidth')
    expect(vue).toContain('innerWidth')

    const confirmBody = vue.match(
      /function handleConfirm\(\): void \{([\s\S]*?)\n\}\n\n\/\*\* Esc/
    )?.[1]
    expect(confirmBody).toBeTruthy()
    expect(confirmBody).toContain('rotate(0deg)')
    expect(confirmBody).toContain('rotate(${DISPATCH_END_ROTATE_DEG}deg)')
    expect(confirmBody).not.toMatch(/rotate\(-/)
    expect(0).toBeLessThan(apexYFrac)
    expect(apexYFrac).toBeLessThan(1)
    const assemblyAnims = [
      ...(confirmBody ?? '').matchAll(
        /trackAnim\(\s*assembly,\s*(\[[\s\S]*?\])\s*,\s*(\{[\s\S]*?\})\s*\)/g
      )
    ]
    expect(assemblyAnims.length).toBeGreaterThanOrEqual(2)
    for (const match of assemblyAnims) {
      const keyframes = match[1] ?? ''
      const options = match[2] ?? ''
      expect(keyframes).not.toMatch(/\beasing\s*:/)
      expect(options).toMatch(/\beasing\s*:/)
      expect(options).toContain('DISPATCH_FLIGHT_MS')
    }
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
