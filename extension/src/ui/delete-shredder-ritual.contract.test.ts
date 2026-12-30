/**
 * 删除碎纸仪式契约（共享层）：判定入口、失败不碎编排、纸条参数、真实文本切片。
 * Vault.vue / Detail.vue / locales 接线断言见同目录 wiring 测（随 UI 面合入）。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const physics = readFileSync(
  resolve(import.meta.dirname, 'delete-shredder-ritual-physics.ts'),
  'utf8'
)
const listPlay = readFileSync(resolve(import.meta.dirname, 'delete-shredder-list-play.ts'), 'utf8')
const detailPlay = readFileSync(
  resolve(import.meta.dirname, 'delete-shredder-detail-play.ts'),
  'utf8'
)
const orchestrate = readFileSync(
  resolve(import.meta.dirname, 'delete-shredder-vault-orchestrate.ts'),
  'utf8'
)
const detailRitual = readFileSync(resolve(import.meta.dirname, 'DetailShredderRitual.vue'), 'utf8')
const ritualCss = readFileSync(resolve(import.meta.dirname, 'delete-shredder-ritual.css'), 'utf8')
const tokenCss = readFileSync(
  resolve(import.meta.dirname, '../../../packages/design-tokens/css/delete-shredder.css'),
  'utf8'
)

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')
}

describe('delete-shredder-ritual 契约（共享层）', () => {
  it('判定入口统一走 interfaceAnimationEnabled()', () => {
    expect(orchestrate).toContain('interfaceAnimationEnabled()')
    expect(detailRitual).toContain('interfaceAnimationEnabled()')
  })

  it('列表编排：API 失败 markFailed 不 play；整批仪式未完前不提前 removeLocally', () => {
    expect(orchestrate).toContain("outcome === 'fail'")
    expect(orchestrate).toContain('markFailed')
    expect(orchestrate).toContain('isSlotInVisibleScrollViewport')
    expect(orchestrate).toContain('playListRowShred')
    expect(orchestrate).toMatch(/if \(outcome === 'fail'\)[\s\S]*?continue/)
    expect(orchestrate).toContain('Promise.all(activeRuntimes.map(r => r.done))')
    expect(orchestrate).toMatch(
      /for \(const id of succeededIds\)\s*\{\s*hooks\.removeLocally\(id\)/
    )
  })

  it('列表 play：先解 contentVisibility 再锁槽 + fixed portal 凹槽底板；startDelay 只推迟开播', () => {
    expect(listPlay).toContain('contentVisibility')
    expect(listPlay).toMatch(/contentVisibility = 'visible'[\s\S]*?getBoundingClientRect\(\)/)
    expect(listPlay).toContain('style.height = `${slotH.toFixed(1)}px`')
    expect(listPlay).toContain('style.minHeight = `${slotH.toFixed(1)}px`')
    expect(listPlay).toContain("classList.add('dsr-vault-slot', 'dsr-vault-slot--shredding')")
    expect(listPlay).toContain('dsr-vault-portal')
    expect(listPlay).toContain('dsr-vault-portal--dropping')
    expect(listPlay).toContain('--dsr-slot-well-bg')
    expect(listPlay).toContain("style.position = 'fixed'")
    expect(listPlay).toContain('document.body')
    expect(listPlay).toContain('append(cutlinesEl, stripsEl, floorEl)')
    expect(listPlay).toMatch(/appendChild\(portal\)[\s\S]*?startDelay/)
  })

  it('详情仪式：真实内容零偏移零缩放直接喂入 + 底部固定三明治进纸口 + 4 相位全宽切丝 + 堆层 + failure → restored', () => {
    expect(detailRitual).toContain('position: fixed')
    expect(detailRitual).toContain('resolveRealContentTargets')
    expect(detailRitual).toContain('applyRealContentShift')
    expect(detailRitual).not.toContain('dsr-detail-paper-proxy')
    expect(detailRitual).toContain('dsr-detail-back-dock')
    expect(detailRitual).toContain('dsr-detail-pile-layer')
    expect(detailRitual).toContain('for (let col = phaseSlot; col < colCount; col += 4)')
    expect(detailRitual).toContain("emit('restored')")
    expect(detailRitual).toContain("emit('done')")
    expect(detailRitual).toContain("finalOutcome === 'failure'")
  })

  it('纸条参数上限与真实文本切片（禁重复拼接）', () => {
    expect(physics).toContain('STRIP_TARGET_WIDTH_PX = 8.2')
    expect(physics).toContain('LIST_CUTLINES_MS = 300')
    expect(physics).toContain('LIST_STRIP_STAGGER_STEP_MS = 36')
    expect(physics).toContain('LIST_STRIP_DROOP_MS = 650')
    expect(physics).toContain('LIST_PILE_DWELL_MS = 350')
    expect(physics).toContain('STRIP_OPACITY_LOCKED = 1')
    expect(physics).toContain('DETAIL_STRIP_MAX_ROT_DEG = 1.8')
    expect(physics).toContain('DETAIL_STRIP_MAX_DRIFT_PX = 1.8')
    expect(physics).toContain('LIST_BATCH_TOTAL_CAP_MS = 3000')
    expect(physics).toContain('DETAIL_LONG_TOTAL_CAP_MS = 1800')
    expect(listPlay).toContain('禁止重复拼接')
    expect(detailPlay).toContain('禁止重复拼接')
    expect(detailPlay).not.toMatch(/\$\{band\.text\}.*\$\{band\.text\}/)
  })

  it('碎纸层零 --accent 引用：切条保持卡片资产身份外观（暖纸底/赭黄轨/青玉书签）与计算样式克隆', () => {
    const forbiddenAccentRe = /--(?:accent(?:-hover)?|on-accent|surface-accent-soft)\b/
    const shredderSources = [
      ['packages/design-tokens/css/delete-shredder.css', tokenCss],
      ['extension/src/ui/delete-shredder-ritual.css', ritualCss],
      ['extension/src/ui/delete-shredder-list-play.ts', listPlay],
      ['extension/src/ui/delete-shredder-detail-play.ts', detailPlay],
      ['extension/src/ui/delete-shredder-vault-orchestrate.ts', orchestrate],
      ['extension/src/ui/delete-shredder-ritual-physics.ts', physics],
      ['extension/src/ui/DetailShredderRitual.vue', detailRitual]
    ] as const

    for (const [label, src] of shredderSources) {
      expect(stripComments(src), `${label} 禁止引用 --accent* / --surface-accent-soft`).not.toMatch(
        forbiddenAccentRe
      )
    }

    // token 层：碎纸纸面/纸缝/克隆轨全部绑定资产身份 token
    expect(tokenCss).toContain('--dsr-strip-paper: var(--asset-highlight-bg)')
    expect(tokenCss).toContain('--dsr-strip-paper-bookmark: var(--asset-bookmark-bg)')
    expect(tokenCss).toContain('--dsr-strip-seam-highlight: var(--asset-highlight-border)')
    expect(tokenCss).toContain('--dsr-strip-seam-bookmark: var(--asset-bookmark-border)')
    expect(tokenCss).toContain('--dsr-cloned-rail-bg: var(--asset-highlight-rail)')

    // 结构样式层：书签纸条不再套牛皮纸色；赭黄轨与元信息走资产身份 token；克隆轨吃 --dsr-cloned-rail-bg
    expect(ritualCss).toMatch(
      /\.dsr-fold-strip--bookmark\s*\{[^}]*var\(--dsr-strip-paper-bookmark\)/s
    )
    expect(ritualCss).not.toMatch(/\.dsr-fold-strip--bookmark\s*\{[^}]*--dsr-strip-paper-kraft/s)
    expect(ritualCss).toMatch(
      /\.dsr-fold-strip__rail\s*\{[^}]*background:\s*var\(--asset-highlight-rail\)/s
    )
    expect(ritualCss).toMatch(
      /\.dsr-fold-strip__clone\s+\.type-card-highlight-quote__quote::before\s*\{[^}]*background:\s*var\(--dsr-cloned-rail-bg\)/s
    )

    // 列表播放层：真实卡片克隆切片 + 继承计算样式与 ::before 轨色
    expect(listPlay).toContain('cardEl.cloneNode(true)')
    expect(listPlay).toContain('window.getComputedStyle')
    expect(listPlay).toContain('--dsr-cloned-rail-bg')
  })
})
