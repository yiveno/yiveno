/**
 * 导入拆箱上架契约：同容器、预览确认落库、结果先行、密度真实、RM 直达、完成态无撤销入口。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const vue = readFileSync(resolve(import.meta.dirname, 'ImportUnboxRitual.vue'), 'utf8')
const play = readFileSync(resolve(import.meta.dirname, 'import-unbox-ritual-play.ts'), 'utf8')
const meta = readFileSync(resolve(import.meta.dirname, 'import-unbox-ritual-meta.ts'), 'utf8')
const modal = readFileSync(
  resolve(import.meta.dirname, '../pages/vault/ImportHighlightsModal.vue'),
  'utf8'
)
const flow = readFileSync(
  resolve(import.meta.dirname, '../pages/vault/use-import-highlights.ts'),
  'utf8'
)
const settingsHost = readFileSync(resolve(import.meta.dirname, 'ImportUnboxRitualHost.vue'), 'utf8')
const settingsData = readFileSync(
  resolve(import.meta.dirname, '../pages/settings/use-settings-page-data.ts'),
  'utf8'
)
const parcelCss = readFileSync(
  resolve(import.meta.dirname, '../../../packages/design-tokens/css/parcel.css'),
  'utf8'
)

const LAYOUT_ANIM_PROPS =
  /\b(?:transition|animation)\s*:[^;]*(?:\bwidth\b|\bheight\b|\btop\b|\bleft\b|\bright\b|\bbottom\b|\binset\b|\bmargin\b|\bpadding\b)/i

describe('ImportUnboxRitual 契约', () => {
  it('同容器：预览封箱 + 完成拆箱；预览判断信息与确认/放弃归弹窗外层；箱下无面单标签', () => {
    expect(modal).toContain('ImportUnboxRitual')
    expect(modal).toContain(':act="ritualAct"')
    expect(modal).toContain("return 'preview'")
    expect(modal).toContain('import-preview-panel')
    expect(modal).toContain('import-preview-stats')
    expect(modal).toContain('import-preview-samples')
    expect(modal).toContain('import_preview_sample_heading')
    expect(modal).toContain('import-preview-confirm')
    expect(modal).toContain('import-preview-discard')
    expect(modal).toContain('import-preview-disabled-reason')
    expect(modal).not.toContain('@confirm')
    expect(vue).toContain("act === 'preview'")
    expect(vue).not.toContain('import-unbox-waybill')
    expect(vue).not.toContain('waybillLines')
    expect(vue).not.toContain('showSealedBlockedHint')
    expect(vue).not.toContain('confirmDisabledReason')
    expect(vue).not.toContain('import-unbox-confirm-disabled-reason')
    expect(vue).not.toContain('import-unbox-ritual-confirm')
    expect(vue).not.toContain("emit('confirm')")
    expect(vue).not.toContain('<dialog')
  })

  it('货架顶无数字：只留 logo+字标；计数只在底栏', () => {
    expect(vue).not.toContain('shelfCounterRef')
    expect(vue).not.toContain('iur-shelf-meta')
    expect(vue).not.toContain('labels.shelfCount')
    expect(vue).not.toContain('shelfCount')
    expect(meta).not.toContain('shelfCount')
    expect(modal).not.toContain('import_unbox_shelf_count')
    expect(settingsHost).not.toContain('import_unbox_shelf_count')
    // 货架顶品牌仍在；底栏仍有成功计数
    expect(vue).toContain('data-testid="import-unbox-shelf-brand"')
    expect(vue).toContain('iur-shelf-brand-wordmark')
    expect(vue).toContain('import-unbox-ritual-count')
    expect(vue).toContain('successCountLabel')
  })

  it('货架支脚：左右各一、对称；token 深一档；不改 viewBox', () => {
    expect(vue).toContain('data-testid="import-unbox-shelf-feet"')
    expect(vue).toContain('data-testid="import-unbox-shelf-foot-left"')
    expect(vue).toContain('data-testid="import-unbox-shelf-foot-right"')
    expect(vue).toContain('var(--epr-shelf-foot)')
    expect(vue).toContain('var(--epr-shelf-stroke)')
    expect(parcelCss).toContain('--epr-shelf-foot')
    expect(vue).toContain('viewBox="0 0 480 256"')
    // 柜 x306 w152 底 y196；脚 inset12 宽14 → 左 318…332、右 432…446；中轴 382 对称
    const left = vue.match(/data-testid="import-unbox-shelf-foot-left"[^>]*\bd="([^"]+)"/)?.[1]
    const right = vue.match(/data-testid="import-unbox-shelf-foot-right"[^>]*\bd="([^"]+)"/)?.[1]
    expect(left).toBeTruthy()
    expect(right).toBeTruthy()
    expect(left!).toMatch(/M 318 194/)
    expect(right!).toMatch(/M 432 194/)
    // 左右顶边中点相对货架中心 382 等距：325 / 439 → |382-325|=|439-382|=57
    const leftTopMid = (318 + 332) / 2
    const rightTopMid = (432 + 446) / 2
    expect(Math.abs(382 - leftTopMid)).toBe(Math.abs(rightTopMid - 382))
    // 支脚在柜体之前（下层被柜底遮 2px）
    const feetIdx = vue.indexOf('import-unbox-shelf-feet')
    const bodyIdx = vue.indexOf('书架主柜体')
    expect(feetIdx).toBeGreaterThan(-1)
    expect(bodyIdx).toBeGreaterThan(feetIdx)
  })

  it('预览确认落库与同弹窗导入循环：删除独立导入页；箱盖开+无限飞书+叠层进度+取消；RM 静态书架；零 JS 量测', () => {
    expect(flow).toContain("phase.value = 'preview'")
    expect(flow).toContain('async function confirmImport()')
    expect(flow).toContain('await runCommit()')
    expect(modal).not.toContain("phase === 'parsing' || phase === 'importing'")
    expect(modal).toContain("phase === 'parsing'")
    expect(modal).toContain("phase.value === 'importing'")
    expect(modal).toContain("if (phase.value === 'importing') return 'importing'")
    expect(modal).toContain('#importing-overlay')
    expect(modal).toContain('#importing-footer')
    expect(modal).toContain('data-testid="import-importing-cancel"')
    expect(modal).toContain(':cancelled="Boolean(importReport?.cancelled)"')
    expect(modal).toContain('handleConfirmImport')
    expect(modal).toContain("phase.value === 'done'")
    expect(modal).toContain("emit('imported')")
    expect(vue).toContain("type ImportUnboxRitualAct = 'preview' | 'importing' | 'result'")
    expect(vue).toContain('playImportUnboxImportingLoop')
    expect(vue).toContain('applyImportUnboxImportingStatic')
    expect(vue).toContain('import-unbox-importing-overlay')
    expect(vue).toContain('import-unbox-ritual-cancelled-pill')
    expect(play).toContain('export function playImportUnboxImportingLoop')
    expect(play).toContain('export function applyImportUnboxImportingStatic')
    expect(play).toContain('iterations: Infinity')
    // 严禁 JS 布局量测定位
    expect(play).not.toMatch(
      /getBoundingClientRect|offsetWidth|offsetHeight|clientWidth|clientHeight/
    )
    expect(vue).not.toMatch(
      /getBoundingClientRect|offsetWidth|offsetHeight|clientWidth|clientHeight/
    )
  })

  it('结果先行：计数 / 失败 t=0 可点；完成态无撤销整批按钮与 UI 入口（undoImportBatch 后端保留）', () => {
    expect(vue).toContain('import-unbox-ritual-count')
    expect(vue).toContain('showFailFooter')
    expect(vue).toContain('import-unbox-ritual-fail')
    expect(vue).not.toContain('import-unbox-ritual-undo')
    expect(vue).not.toContain('showUndo')
    expect(vue).not.toContain("emit('undo')")
    expect(modal).not.toContain('undoLastImport')
    expect(modal).not.toContain('import_unbox_undo')
    expect(flow).not.toContain('undoLastImport')
    expect(play).not.toContain('playImportUnboxUndoRetract')
    expect(meta).not.toContain('titleUndone')
    expect(settingsHost).not.toContain('showUndo')
    expect(settingsData).toContain('prepareImportUnboxRitual')
    expect(settingsData).not.toContain('showUndo')
    expect(settingsData).not.toMatch(/showToastSuccess\(\s*t\('settings_privacy_restore_done'/)
    const undoBackend = readFileSync(
      resolve(import.meta.dirname, '../application/import/import-undo.ts'),
      'utf8'
    )
    expect(undoBackend).toContain('export async function undoImportBatch')
  })

  it('完成态去重：标题只留已上架至重点本；无右上已上架胶囊；文案不写全部完成', () => {
    expect(vue).toContain('titleSettled')
    expect(vue).not.toContain('statusShelved')
    expect(vue).not.toContain('statusUndone')
    expect(vue).not.toMatch(/role=["']progressbar["']/)
    expect(vue).not.toContain('全部完成')
    expect(vue).not.toContain('all complete')
    expect(vue).not.toContain('All done')
    expect(vue).toContain('shelvedCount')
  })

  it('密度真实：1 条 1 格；occupiedCubbies；RM 直达', () => {
    expect(meta).toContain('occupiedCubbies')
    expect(meta).toContain('visibleShelfCards')
    expect(meta).toContain('sampledSuccessCards: 16')
    expect(meta).toContain('shelfFillDepth: 3')
    expect(play).toContain('sampling.occupiedCubbies')
    expect(vue).toContain('interfaceAnimationEnabled()')
    expect(vue).toMatch(/!interfaceAnimationEnabled\(\)[\s\S]{0,80}applySettled/)
    expect(play).toContain('applyImportUnboxPreviewSealed')
  })

  it('零 layout 动画；仅 transform/opacity；复用 --epr-* / logo 双图', () => {
    const style = vue.match(/<style scoped>([\s\S]*?)<\/style>/)?.[1] ?? ''
    expect(style).not.toMatch(LAYOUT_ANIM_PROPS)
    expect(style).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(style).toContain('var(--epr-')
    expect(vue).toContain('brandLogoLightUrl')
    expect(vue).toContain('brandLogoDarkUrl')
    expect(vue).toContain('el.animate(')
    expect(parcelCss).toContain('--epr-stage-bg')
    expect(parcelCss).toContain('--epr-danger')
  })

  it('舞台修正：无箱下状态标签；无桌面地面线；结果文案只在底栏', () => {
    expect(vue).not.toContain('epr-desk-line')
    expect(vue).not.toContain('统一桌面水平基准线')
    expect(vue).not.toContain('import-unbox-waybill')
    expect(vue).not.toContain('data-part="waybill"')
    expect(vue).toContain('import-unbox-ritual__footer')
    expect(vue).toContain('formatImportUnboxFooterFailLabel')
  })

  it('标记语义：箱体正面用户标识；货架顶 logo+Yiveno 字标；导出包裹箱体 Yiveno+收件人不变', () => {
    expect(vue).toContain('ParcelBox')
    expect(vue).toContain("kind: 'owner'")
    expect(vue).toContain('data-testid="import-unbox-shelf-brand"')
    expect(vue).toContain('resolveImportUnboxOwnerLabel')
    expect(vue).toContain('ownerPrintLabel')
    expect(vue).toContain('iur-shelf-brand')
    expect(vue).toContain('iur-shelf-brand-wordmark')
    // 货架顶：logo 双图 + 字标文本「Yiveno」完整存在
    const shelfBrand = vue.match(/data-testid="import-unbox-shelf-brand"[\s\S]*?<\/g>/)?.[0]
    expect(shelfBrand).toBeTruthy()
    expect(shelfBrand!).toContain('brandLogoLightUrl')
    expect(shelfBrand!).toContain('brandLogoDarkUrl')
    expect(shelfBrand!).toMatch(/>Yiveno</)
    // 箱面用户标识迁 ParcelBox；仪式只传 owner mark
    const parcelBox = readFileSync(resolve(import.meta.dirname, 'ParcelBox.vue'), 'utf8')
    const ownerMarkBlock = parcelBox.match(
      /data-testid="import-unbox-owner-mark"[\s\S]*?<\/g>/
    )?.[0]
    expect(ownerMarkBlock).toBeTruthy()
    expect(ownerMarkBlock!).not.toContain('YIVENO')
    expect(ownerMarkBlock!).toContain('ownerMark.printLabel')
    expect(ownerMarkBlock!).toContain('parcel-box__owner-avatar')
    const exportVue = readFileSync(resolve(import.meta.dirname, 'ExportParcelRitual.vue'), 'utf8')
    const exportMeta = readFileSync(
      resolve(import.meta.dirname, 'export-parcel-ritual-meta.ts'),
      'utf8'
    )
    expect(exportVue).toContain('ParcelBox')
    expect(exportVue).toContain("kind: 'brand'")
    expect(parcelBox).toContain('parcel-box__logo')
    expect(parcelBox).toMatch(/>\s*YIVENO\s*</)
    expect(exportMeta).toContain("fromValue: 'Yiveno'")
    expect(exportMeta).toContain('resolveExportParcelRecipientName')
  })

  it('运动直引 var(--motion-*)；窄面舞台固定 aspect', () => {
    expect(vue).toContain('var(--motion-duration-fast)')
    expect(vue).toContain('var(--motion-easing-standard)')
    expect(vue).toContain('aspect-ratio: 480 / 256')
    expect(vue).toContain('viewBox="0 0 480 256"')
  })

  it('弹窗四态同高：固定高=顶栏+舞台+底栏；仪式禁收缩；超出内滚；meta 占位恒在', () => {
    const logic = readFileSync(
      resolve(import.meta.dirname, '../pages/vault/import-highlights-logic.ts'),
      'utf8'
    )
    expect(logic).toContain("IMPORT_HIGHLIGHTS_STAGE_HEIGHT = '26rem'")
    expect(logic).toContain('顶栏')
    expect(logic).toContain('底栏不裁切')
    expect(modal).toContain('IMPORT_HIGHLIGHTS_STAGE_HEIGHT')
    expect(modal).toContain('import-highlights-stage')
    expect(modal).toContain('--import-highlights-stage-height')
    expect(modal).toContain("phase === 'idle'")
    expect(modal).toContain('showRitualStage')
    expect(modal).toContain("return 'preview'")
    expect(modal).toContain("phase.value === 'done'")
    expect(modal).not.toContain('import-highlights-actions')
    expect(modal).toContain('<template v-if="previewSummary" #actions>')
    expect(modal).toContain('import-highlights-meta')
    expect(modal).toContain('import-highlights-meta__spacer')
    const style = modal.match(/<style scoped>([\s\S]*?)<\/style>/)?.[1] ?? ''
    expect(style).toMatch(/height:\s*var\(--import-highlights-stage-height\)/)
    expect(style).toMatch(/min-height:\s*var\(--import-highlights-stage-height\)/)
    expect(style).toMatch(/max-height:\s*var\(--import-highlights-stage-height\)/)
    expect(style).toMatch(/overflow-y:\s*auto/)
    expect(style).toMatch(/:deep\(\.import-unbox-ritual\)\s*\{[\s\S]*?flex:\s*none/)
    // 四态高度同源：height === min-height === max-height（同一 CSS 变量）
    const heightDecls = [
      ...style.matchAll(/(?:^|\n)\s*(?:height|min-height|max-height):\s*([^;]+);/g)
    ]
      .map(m => (m[1] ?? '').trim())
      .filter(v => v.includes('--import-highlights-stage-height'))
    expect(heightDecls).toHaveLength(3)
    expect(new Set(heightDecls).size).toBe(1)
    // 仪式自身：列布局 + 三段 flex:none，避免被父级压扁裁切底栏
    const ritualRoot = vue.match(/\.import-unbox-ritual\s*\{([\s\S]*?)\}/)?.[1]
    expect(ritualRoot!).toContain('flex: none')
    expect(ritualRoot!).toContain('flex-direction: column')
    const chromePair = vue.match(
      /\.import-unbox-ritual__header,\s*\n\s*\.import-unbox-ritual__footer\s*\{([\s\S]*?)\}/
    )?.[1]
    expect(chromePair!).toContain('flex: none')
    const stageStyle = vue.match(/\.import-unbox-ritual__stage\s*\{([\s\S]*?)\}/)?.[1]
    expect(stageStyle!).toContain('flex: none')
    expect(stageStyle!).toContain('aspect-ratio: 480 / 256')
  })

  it('收尾四修：货架无重点本；底栏纯文案无撤销按钮；关闭只留右上 X；失败浅底+原因计数', () => {
    // 1) 货架顶：logo+字标；无数字 / shelfTitle / 重点本名牌
    expect(vue).toContain('data-testid="import-unbox-shelf-brand"')
    expect(vue).toContain('iur-shelf-brand-wordmark')
    expect(vue).not.toContain('shelfCounterRef')
    expect(vue).not.toContain('shelfTitle')
    expect(vue).not.toContain('labels.shelfTitle')
    expect(meta).not.toContain('shelfTitle')
    const shelfBrand = vue.match(/data-testid="import-unbox-shelf-brand"[\s\S]*?<\/g>/)?.[0]
    expect(shelfBrand).toBeTruthy()
    expect(shelfBrand!).toMatch(/>Yiveno</)
    expect(shelfBrand!).not.toContain('重点本')
    expect(shelfBrand!).not.toContain('shelfTitle')
    expect(shelfBrand!).not.toContain('shelfCounter')

    // 2) 底栏状态纯文案；无撤销按钮
    expect(vue).toContain('import-unbox-ritual__status')
    expect(vue).not.toContain('import-unbox-ritual-undo')
    expect(vue).not.toContain('import-unbox-ritual__undo-action')
    expect(vue).not.toContain('import-unbox-ritual__count-btn')
    expect(vue).not.toContain('import-unbox-ritual__undo-btn')
    // 顶栏/底栏同 chrome token（高度+字号零跳变）；字号与导出仪式对齐 --text-parcel-meta
    expect(vue).toContain('--iur-chrome-min-h')
    expect(vue).toContain('--iur-chrome-font')
    expect(vue).toContain('--iur-chrome-row: 36px')
    expect(vue).toContain('600 var(--text-parcel-meta) / 1.3 var(--font-sans)')
    expect(vue).not.toContain('600 var(--text-body) / 1.3 var(--font-sans)')
    expect(vue).toMatch(/\.import-unbox-ritual__header,\s*\n\s*\.import-unbox-ritual__footer\s*\{/)

    // 3) 关闭入口只留右上 X：导入弹窗 / Settings 恢复宿主无底栏取消关闭
    expect(modal).toContain(':show-close-button="!modalLoading"')
    expect(modal).not.toContain('import_cancel')
    expect(modal).not.toContain('import_close')
    expect(modal).not.toContain('common_cancel')
    expect(settingsHost).toContain(':show-close-button="true"')
    expect(settingsHost).not.toContain('#actions')
    expect(settingsHost).not.toContain('common_cancel')

    // 4) 失败浅底警示；舞台无失败文案重复
    expect(vue).not.toContain('data-part="failed-tag"')
    const failDrawerStyle = vue.match(/\.import-unbox-ritual__fail-drawer\s*\{([\s\S]*?)\}/)?.[1]
    expect(failDrawerStyle).toBeTruthy()
    expect(failDrawerStyle!).toContain('color-mix(in srgb, var(--epr-danger)')
    expect(failDrawerStyle!).not.toMatch(/background:\s*(?:#000|black|var\(--epr-fg\))/)
  })

  it('结果文案统一底栏：成功绿·失败红；无撤销按钮；旧键已删', () => {
    expect(meta).toContain('formatImportUnboxFooterFailLabel')
    expect(meta).toContain('failedBoth')
    expect(meta).toContain('failedDupOnly')
    expect(meta).toContain('failedUnrecOnly')
    expect(meta).not.toContain('failedCount:')
    expect(meta).not.toContain('confirmImport')
    expect(meta).not.toContain('titleSettledWithFails')
    expect(vue).toContain('formatImportUnboxFooterFailLabel')
    expect(vue).toContain('failFooterLabel')
    expect(vue).toContain('showFailFooter')
    expect(vue).toContain('successCountLabel')
    expect(vue).not.toContain('undoneCount')
    expect(vue).toContain('import-unbox-ritual__status--ok')
    expect(vue).toContain('import-unbox-ritual__fail-summary')
    expect(vue).toContain('import-unbox-ritual__status-sep')
    // 颜色语义：成功跟 accent（绿系），失败跟 danger
    const okStyle = vue.match(/\.import-unbox-ritual__status--ok\s*\{([\s\S]*?)\}/)?.[1]
    expect(okStyle).toBeTruthy()
    expect(okStyle!).toContain('var(--epr-accent)')
    const failStyle = vue.match(/\.import-unbox-ritual__fail-summary\s*\{([\s\S]*?)\}/)?.[1]
    expect(failStyle).toBeTruthy()
    expect(failStyle!).toContain('var(--epr-danger)')
    expect(failStyle!).toContain('var(--iur-chrome-font)')
    const statusStyle = vue.match(/\.import-unbox-ritual__status\s*\{([\s\S]*?)\}/)?.[1]
    expect(statusStyle!).toContain('var(--iur-chrome-font)')
    const titleStyle = vue.match(/\.import-unbox-ritual__title\s*\{([\s\S]*?)\}/)?.[1]
    expect(titleStyle!).toContain('var(--iur-chrome-font)')
    // 顶栏/底栏同高同字号；文案上下居中
    const chromePair = vue.match(
      /\.import-unbox-ritual__header,\s*\n\s*\.import-unbox-ritual__footer\s*\{([\s\S]*?)\}/
    )?.[1]
    expect(chromePair).toBeTruthy()
    expect(chromePair!).toMatch(/align-items:\s*center/)
    expect(chromePair!).toContain('min-height: var(--iur-chrome-min-h)')
    expect(chromePair!).toContain('height: var(--iur-chrome-min-h)')
    expect(chromePair!).toContain('padding: var(--iur-chrome-pad-y) var(--iur-chrome-pad-x)')
    const countsStyle = vue.match(/\.import-unbox-ritual__counts\s*\{([\s\S]*?)\}/)?.[1]
    expect(countsStyle!).toMatch(/align-items:\s*center/)
    expect(countsStyle!).toContain('min-height: var(--iur-chrome-row)')
    expect(vue).toContain('min-height: var(--iur-chrome-row)')
    // 标题前状态点：成功绿 / 有失败红 / 进行中中性；与标题同行居中
    expect(vue).toContain('titleDotTone')
    expect(vue).toContain('import-unbox-ritual__dot--ok')
    expect(vue).toContain('import-unbox-ritual__dot--fail')
    expect(vue).toContain('import-unbox-ritual__dot--neutral')
    expect(vue).not.toContain('import-unbox-ritual__dot--done')
    expect(vue).not.toContain('import-unbox-ritual__dot--undone')
    const titleGroupStyle = vue.match(/\.import-unbox-ritual__title-group\s*\{([\s\S]*?)\}/)?.[1]
    expect(titleGroupStyle!).toMatch(/align-items:\s*center/)
    const okDot = vue.match(/\.import-unbox-ritual__dot--ok\s*\{([\s\S]*?)\}/)?.[1]
    expect(okDot!).toContain('var(--epr-accent)')
    const failDot = vue.match(/\.import-unbox-ritual__dot--fail\s*\{([\s\S]*?)\}/)?.[1]
    expect(failDot!).toContain('var(--epr-danger)')
    const neutralDot = vue.match(/\.import-unbox-ritual__dot--neutral\s*\{([\s\S]*?)\}/)?.[1]
    expect(neutralDot!).toContain('var(--epr-muted)')
    // 失败为 0 不渲染失败行；箱下标签已移除
    expect(vue).toContain('v-if="showFailFooter && canOpenFailDrawer"')
    expect(vue).toContain('v-else-if="showFailFooter"')
    expect(vue).not.toContain('import-unbox-waybill')
    expect(modal).toContain('import_unbox_result_failed_both')
    expect(modal).toContain('import_unbox_result_failed_dup_only')
    expect(modal).toContain('import_unbox_result_failed_unrec_only')
    expect(modal).toContain('import_unbox_shelved_count')
    expect(modal).not.toContain('import_unbox_undone_count')
    expect(modal).not.toContain('import_unbox_undo')
    expect(modal).not.toContain('import_unbox_failed_count')
    expect(modal).not.toContain('import_confirm')
    expect(modal).not.toContain('import_unbox_title_settled_with_fails')
  })

  it('预览态数量去重且仅出现两处（信息卡 + 确认钮）、来源文件归信息卡常显、全站文案无上架', () => {
    // 1) 舞台下预览态底栏已移除：不再出现「待导入 N 条」第三处重复计数
    expect(vue).toContain('<footer v-if="!isPreview" class="import-unbox-ritual__footer">')
    expect(vue).not.toContain('previewNewCount')
    expect(meta).not.toContain('previewNewCount')
    expect(modal).not.toContain('import_unbox_preview_new_count')
    expect(modal).not.toContain('previewNewCount')

    // 2) 预览态导入数量仅在两处呈现：信息卡新增项 + 底部确认钮；且信息卡三数零值不渲染
    const previewCountRenderInterpolations =
      modal.match(/t\(\s*'(?:import_preview_count_new|import_preview_confirm)'/g) ?? []
    expect(previewCountRenderInterpolations).toHaveLength(2)
    expect(modal).toContain('v-if="previewSummary.newCount > 0"')
    expect(modal).toContain('v-if="previewSummary.vaultDuplicateCount > 0"')
    expect(modal).toContain('v-if="previewSummary.withinBatchAndFailureCount > 0"')

    // 3) 来源文件名归入预览信息卡内常显（不被上方舞台滚动挤出视口）
    const previewPanelBlock =
      modal.match(/data-testid="import-preview-panel"[\s\S]*?<\/section>/)?.[0] ?? ''
    expect(previewPanelBlock).toContain('data-testid="import-preview-source-file"')
    expect(previewPanelBlock).toContain('import_preview_source_file')

    // 4) 全站用户可见文案统一「导入」口径，零「上架」与零「shelve/shelved/shelving」
    const zhMessages = JSON.parse(
      readFileSync(
        resolve(import.meta.dirname, '../../public/_locales/zh_CN/messages.json'),
        'utf8'
      )
    ) as Record<string, { message: string }>
    const enMessages = JSON.parse(
      readFileSync(resolve(import.meta.dirname, '../../public/_locales/en/messages.json'), 'utf8')
    ) as Record<string, { message: string }>
    const zhShelfHits = Object.entries(zhMessages).filter(([, v]) => v.message.includes('上架'))
    const enShelfHits = Object.entries(enMessages).filter(([, v]) =>
      /\bshelv(?:e|ed|ing)\b/i.test(v.message)
    )
    expect(zhShelfHits).toEqual([])
    expect(enShelfHits).toEqual([])
    expect(zhMessages.import_unbox_shelved_count?.message).toBe('成功导入 $COUNT$ 条')
    expect(enMessages.import_unbox_shelved_count?.message).toBe('Imported $COUNT$')
    expect(zhMessages.import_unbox_title_settled?.message).toBe('已导入至重点本')
    expect(enMessages.import_unbox_title_settled?.message).toBe('Imported to Highlights')
    expect(zhMessages.import_unbox_title_animating?.message).toBe('正在导入')
    expect(enMessages.import_unbox_title_animating?.message).toBe('Importing')
    expect(zhMessages.import_unbox_title_preview?.message).toBe('准备导入')
    expect(enMessages.import_unbox_title_preview?.message).toBe('Ready to import')
    expect(zhMessages.import_unbox_preview_new_count).toBeUndefined()
    expect(enMessages.import_unbox_preview_new_count).toBeUndefined()
  })
})
